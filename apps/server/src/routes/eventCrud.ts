import {one} from "../db/client.js";
import { Hono } from "hono";
import { valid, zValidator } from "../lib/validator.js";
import { createEventInput, isDatetimeOrderInvalid, PUBLISH_AT_STEP_MS, updateEventInput } from "@eventer/shared";
import type {
  CreateEventInput,
  Event,
  UpdateEventInput,
  User,
} from "@eventer/shared";
import type { AppEnv } from "../types.js";
import { requireEventRole } from "../auth/roles.js";
import { isAppAdmin } from "../auth/admin.js";
import { eventsRepo } from "../db/repositories/events.js";
import { scoringCriteriaRepo } from "../db/repositories/scoringCriteria.js";
import { creatorLanguage } from "../lib/creatorLanguage.js";
import { communitiesRepo } from "../db/repositories/communities.js";
import { deleteEventImage, putEventImage } from "./images.js";
import {
  deleteEventDescriptionImage,
  listEventDescriptionImages,
  postEventDescriptionImage,
} from "./eventDescriptionImages.js";
import { collectEventObjects, deleteObjects } from "../lib/mediaCleanup.js";
import { notifyOnPublish } from "../lib/publishNotify.js";
import { checkRegistrationDeadline } from "../lib/registrationDeadline.js";
import { eventSignal, type RefetchSignalTarget } from "../lib/eventSignal.js";
import { deferBackground } from "../runtime.js";
import { publishDeckSync } from "../lib/deckSync.js";

/** 設定の変更で中身が変わる、開いている運営画面へ「取り直して」を送る（D-POLL-MIN 第5段階 5b-2）。
 * `live`: 配信画面のチャットの可否（GET /live-state の chatSource）が読む列 /
 * `qa`: Q&A の有効・匿名設定 / `meet-ranking`: ランキングの表示設定と説明 */
function settingsSignalTargets(prior: Event | null | undefined, next: Event): RefetchSignalTarget[] {
  if (!prior) return [];
  const changed = (keys: readonly (keyof Event)[]) => keys.some((key) => prior[key] !== next[key]);
  const targets: RefetchSignalTarget[] = [];
  if (changed(["chatEnabled", "chatEncrypted", "visibility", "status", "scheduling"])) targets.push(["live", next.id]);
  if (changed(["qaEnabled", "qaAnonymity"])) targets.push(["qa", next.id]);
  if (changed(["meetRanking", "meetRankingNote"])) targets.push(["meet-ranking", next.id]);
  return targets;
}

/** イベントそのものの一覧・作成・更新・公開・画像・削除 */
export const eventCrudRoutes = new Hono<AppEnv>();

/** イベントをコミュニティに紐づけられるか (#264)。
 * 紐づけると相手コミュニティの一覧・KPI（開催数・不発率・新規流入・重複度）に
 * そのまま入ってしまうため、勝手にぶら下げられないようにする。
 *
 * 条件は owner/admin。community_member は誰でも自由に参加できる（POST
 * /communities/:id/membership）ので、「メンバーか」では素通しになってしまう。
 * イベント作成フォームの選択肢も GET /communities/mine（= owner/admin）なので、
 * 画面上の仕様とも一致する。 */
async function canAttachCommunity(
  communityId: string,
  user: User,
): Promise<boolean> {
  if (await isAppAdmin(user)) return true;
  return communitiesRepo.isManager(communityId, user.id);
}

/** 公開イベント一覧 */
eventCrudRoutes.get("/", async (c) => {
  return c.json({ events: await eventsRepo.listPublished() });
});

/** イベント作成（作成者は staff として自動参加） */
eventCrudRoutes.post("/", zValidator("json", createEventInput), async (c) => {
  const user = c.get("user");
  const input = valid<CreateEventInput>(c, "json");
  if (
    input.communityId &&
    !(await canAttachCommunity(input.communityId, user))
  ) {
    return c.json({ error: "forbidden" }, 403);
  }
  const event = await eventsRepo.create(input, user.id);
  if (!event) return c.json({error:"access_changed"},409);
  // 既定の採点項目は作る人の言語で書く (#364)
  await scoringCriteriaRepo.seedDefaults(event.id, {eventId:event.id,actorId:c.get("user").id,permission:"manager"}, await creatorLanguage(c));
  return c.json({ event: (await eventsRepo.findById(event.id))! }, 201);
});

/** The confirmation snapshot is a count only; the PATCH CAS checks its revision. */
eventCrudRoutes.get("/:id/visibility-preview",requireEventRole(["staff"]),async c=>{
  const preview=await one<{accessRevision:number;members:number;voters:number}>(`SELECT e.access_revision accessRevision,
    (SELECT COUNT(*) FROM event_member m WHERE m.event_id=e.id AND m.status<>'canceled') members,
    (SELECT COUNT(DISTINCT v.user_id) FROM event_date_vote v JOIN event_date_option o ON o.id=v.option_id WHERE o.event_id=e.id AND NOT EXISTS(
      SELECT 1 FROM event_member m WHERE m.event_id=e.id AND m.user_id=v.user_id AND m.status<>'canceled')) voters
    FROM event e WHERE e.id=?`,c.req.param("id"));
  return c.json(preview);
});

/** イベント更新（staff のみ） */
eventCrudRoutes.patch(
  "/:id",
  requireEventRole(["staff"]),
  zValidator("json", updateEventInput),
  async (c) => {
    const prior = await eventsRepo.findById(c.req.param("id"));
    const input = valid<UpdateEventInput>(c, "json");
    const scheduleInput = [input.startsAt, input.endsAt, input.scheduling, input.registrationDeadline].some(v => v !== undefined);
    if (scheduleInput && input.expectedAccessRevision !== prior?.accessRevision) return c.json({ error: "schedule_changed" }, 409);
    // 予約公開 (D-EVENT-SCHEDULED-PUBLISH 設計 §5.4 / §5.5)
    if (input.publishAt != null && (input.status === "published" || (input.status ?? prior?.status) !== "draft")) {
      return c.json({ error: "publish_at_invalid" }, 400);
    }
    if (input.publishAt != null && input.publishAt !== prior?.publishAt) {
      if (input.publishAt <= Date.now()) return c.json({ error: "publish_at_past" }, 400);
      // cron-hub は毎時0分・30分にだけ動くので、予約もその時刻だけ
      if (input.publishAt % PUBLISH_AT_STEP_MS !== 0) return c.json({ error: "publish_at_unaligned" }, 400);
    }
    // 下書きに戻す保存と予約を変える保存は、読み込んだ時点の revision が要る。
    // 自動公開は revision を上げるので、古い編集フォームの status: "draft" で
    // 公開したばかりのイベントを黙って下書きに戻せない。
    // 公開する（draft→published）だけなら今まで通り revision なしで通す（POST /publish と同じ）
    const publishStateChanged =
      (input.status === "draft" && prior?.status !== "draft") ||
      (input.publishAt !== undefined && input.publishAt !== (prior?.publishAt ?? null));
    if (publishStateChanged && input.expectedAccessRevision !== prior?.accessRevision) {
      return c.json({ error: "publish_state_changed" }, 409);
    }
    if (prior?.visibility === "public" && input.visibility && input.visibility !== "public" && !(await eventsRepo.nonpublicEligible(prior.id))) {
      return c.json({error:"legacy_visibility_locked"},409);
    }
    if (input.visibility !== undefined && input.visibility !== prior?.visibility) {
      if (input.expectedAccessRevision === undefined || !input.confirmVisibilityChange) return c.json({error:"visibility_confirmation_required"},409);
    }
    // 参加者のみ（暗号化 #582 設計 1.2）。オンにしたら戻せない（公開イベントでも）
    if (input.chatEncrypted === false && prior?.chatEncrypted) {
      return c.json({ error: "chat_encrypted_locked" }, 409);
    }
    // 非公開・限定公開のチャットは暗号化オンが必須（平文の経路は非公開では常に閉じる）
    if (
      input.chatEnabled === true &&
      (input.visibility ?? prior?.visibility) !== "public" &&
      !(input.chatEncrypted ?? prior?.chatEncrypted)
    ) {
      return c.json({ error: "chat_encryption_required" }, 400);
    }
    // 紐づけ先コミュニティを「変える」ときだけ権限を見る (#264)。
    // 編集フォームは現在値をそのまま送り返すので、変更がなければ通す
    // （コミュニティの owner/admin ではないイベントstaffが編集できなくなるため）。
    // 外すだけ（null）は staff なら誰でもできる
    if (input.communityId !== undefined) {
      const next = input.communityId ?? null;
      if (next !== (prior?.communityId ?? null)) {
        if (next && !(await canAttachCommunity(next, c.get("user")))) {
          return c.json({ error: "forbidden" }, 403);
        }
      }
    }
    // 日程調整をやめて直接確定する場合は、有効な開催日時が必須
    if (input.scheduling === false) {
      const startsAt = input.startsAt ?? prior?.startsAt ?? 0;
      const endsAt = input.endsAt ?? prior?.endsAt ?? 0;
      if (!(startsAt > 0 && endsAt > startsAt)) {
        return c.json({ error: "invalid_date" }, 400);
      }
    }
    // 部分更新では片側だけが来るため、スキーマ単独では日時順を検証できない (#495)。
    // 日時変更時は保存済みの反対側と組にする。通常の更新は作成と同じく同時刻を許す。
    if (
      prior &&
      (input.startsAt !== undefined || input.endsAt !== undefined) &&
      isDatetimeOrderInvalid(input.startsAt ?? prior.startsAt, input.endsAt ?? prior.endsAt)
    ) {
      return c.json({ error: "invalid_date" }, 400);
    }
    // 募集締切 (#269) は「更新後の状態」で検証する。入力に含まれない項目は
    // 現在値が残るので、締切だけを送る編集でも、開始日時だけを前倒しする編集でも
    // 同じ不変条件を保てる。
    // なお scheduling は false にしか変更できない（updateEventInput が z.literal(false)）
    // 再開は専用APIで、明示確認と同じbatch内で締切を解除する。
    const violation = checkRegistrationDeadline({
      deadline:
        input.registrationDeadline !== undefined
          ? input.registrationDeadline
          : (prior?.registrationDeadline ?? null),
      scheduling: (prior?.scheduling ?? false) && input.scheduling !== false,
      startsAt: input.startsAt ?? prior?.startsAt ?? 0,
    });
    if (violation) return c.json({ error: violation }, 400);
    const event = await eventsRepo.update(c.req.param("id"), input, c.get("user").id);
    if (!event) return c.json({ error: scheduleInput ? "schedule_changed" : publishStateChanged ? "publish_state_changed" : "access_changed" }, 409);
    await notifyOnPublish(prior, event);
    const targets = settingsSignalTargets(prior, event);
    if (targets.length > 0) await deferBackground(eventSignal.publishRefetch(targets));
    if (prior && prior.contestMode !== event.contestMode) await deferBackground(publishDeckSync(event.id));
    return c.json({ event });
  },
);

/** イベント画像のアップロード/削除（staff のみ。admin はバイパス） */
eventCrudRoutes.put("/:id/image", requireEventRole(["staff"]), putEventImage);
eventCrudRoutes.delete(
  "/:id/image",
  requireEventRole(["staff"]),
  deleteEventImage,
);

/** 説明文・参加者限定文章に差し込む画像 (D-DESC-IMAGE)。編集できる人だけ（PATCH と同じ） */
eventCrudRoutes.get("/:id/description-images", requireEventRole(["staff"]), listEventDescriptionImages);
eventCrudRoutes.post("/:id/description-images", requireEventRole(["staff"]), postEventDescriptionImage);
eventCrudRoutes.delete(
  "/:id/description-images/:imageId",
  requireEventRole(["staff"]),
  deleteEventDescriptionImage,
);

/** 公開（staff のみ） */
eventCrudRoutes.post("/:id/publish", requireEventRole(["staff"]), async (c) => {
  const prior = await eventsRepo.findById(c.req.param("id"));
  const event = await eventsRepo.setStatus(c.req.param("id"), "published", c.get("user").id);
  if (!event) return c.json({ error: "not_found" }, 404);
  await notifyOnPublish(prior, event);
  return c.json({ event });
});

/** イベント削除（staff のみ）。D1 の関連データは FK CASCADE で消えるが、
 * **R2 の実体は CASCADE では消えない** (#424)。表紙画像・写真・動画（本体＋ポスター）・
 * 景品画像のキーを D1 から集めてから行を消し、最後に R2 をベストエフォートで消す。
 * 順序と失敗方向の理由は lib/mediaCleanup.ts */
eventCrudRoutes.delete("/:id", requireEventRole(["staff"]), async (c) => {
  const eventId = c.req.param("id");
  const keys = await collectEventObjects(eventId);
  if (!(await eventsRepo.delete(eventId, c.get("user").id))) return c.json({ error: "access_changed" }, 409);
  await deleteObjects(keys, `[event-delete] event=${eventId}`);
  return c.json({ ok: true });
});
