import { Hono } from "hono";
import type { Context } from "hono";
import {
  attachTalkMaterialInput,
  talkMaterialInput,
  type AttachTalkMaterialInput,
  type TalkMaterial,
  type TalkMaterialInput,
  type TalkMaterialsResponse,
} from "@eventer/shared";
import type { AppEnv } from "../types.js";
import { currentUser } from "../auth/session.js";
import { gateEvent, isEventManager } from "../auth/eventAccess.js";
import { valid, zValidator } from "../lib/validator.js";
import { deferBackground, env } from "../runtime.js";
import { refreshMaterialMeta, refreshTalkMaterialMeta } from "../lib/materialMeta.js";
import { eventMembersRepo } from "../db/repositories/eventMembers.js";
import { decksRepo } from "../db/repositories/decks.js";
import { talkMaterialsRepo, type TalkMaterialRow } from "../db/repositories/talkMaterials.js";

/**
 * 参加者が各自出す発表資料（docs/talk-materials.md）。
 * 出せるのは参加確定のメンバーと運営（飛び込みLTのように、タイムテーブルに紐付いていない人も）。
 * 期限なし・運営へのお知らせなし（オーナー 2026-11-29）。
 */

/** events lab のスライドのサムネ（その OG 画像。まだ無ければ空） */
function thumbnail(row: TalkMaterialRow): string {
  if (row.deck) {
    return row.deck.ogImageVersion
      ? `/api/decks/${row.deck.id}/og-image?v=${row.deck.ogImageVersion}`
      : "";
  }
  return row.ogImage;
}

/** 一覧（イベントを見られる人なら誰でも。未ログイン可。門は worker.ts の requireEventAccess） */
export async function getTalkMaterials(c: Context<AppEnv>) {
  const event = gateEvent(c);
  const viewer = await currentUser(c);
  const member = viewer ? await eventMembersRepo.find(event.id, viewer.id) : null;
  const canManage = viewer ? await isEventManager(event.id, viewer) : false;
  const rows = await talkMaterialsRepo.listByEvent(event.id);
  const materials: TalkMaterial[] = rows.map((r) => ({
    id: r.id,
    title: r.title,
    url: r.url,
    ogImage: thumbnail(r),
    poster: r.poster,
    scheduleItem: r.scheduleItem,
    mine: viewer?.id === r.poster.id,
  }));
  const body: TalkMaterialsResponse = {
    materials,
    canPost: canManage || member?.status === "confirmed",
    canManage,
  };
  return c.json(body);
}

/** 入力の資料を URL と（自分のスライドなら）デッキに解決する。自分のものでないスライドは null */
async function resolveMaterial(
  input: TalkMaterialInput,
  userId: string,
): Promise<{ url: string; deckId: string | null } | null> {
  if (input.url) return { url: input.url, deckId: null };
  const deck = await decksRepo.findBySlug(input.deckSlug!);
  if (!deck || deck.ownerId !== userId) return null;
  return { url: `${env.appBaseUrl}/d/${encodeURIComponent(deck.slug)}`, deckId: deck.id };
}

const sameOrigin = (c: Context) => c.req.header("Origin") === new URL(c.req.url).origin;

/** 出せる・自分のものを直せる人（参加確定のメンバーか運営）。資格の無い人には 403 を返すため先に見る
 * （同じ条件はイベントの書き込みの門が batch の中でも確かめる） */
async function canPost(eventId: string, user: AppEnv["Variables"]["user"]): Promise<boolean> {
  const member = await eventMembersRepo.find(eventId, user.id);
  return member?.status === "confirmed" || (await isEventManager(eventId, user));
}

export const talkMaterialRoutes = new Hono<AppEnv>();
// 認証は /api/events/* の境界（routes/events.ts）で通っている。ここで重ねない (#472)

talkMaterialRoutes.post("/:id/talk-materials", zValidator("json", talkMaterialInput), async (c) => {
  if (!sameOrigin(c)) return c.json({ error: "forbidden_origin" }, 403);
  const eventId = c.req.param("id");
  const user = c.get("user");
  const input = valid<TalkMaterialInput>(c, "json");
  const material = await resolveMaterial(input, user.id);
  if (!material) return c.json({ error: "deck_not_found" }, 404);
  if (!(await canPost(eventId, user))) return c.json({ error: "forbidden" }, 403);
  const id = crypto.randomUUID();
  await talkMaterialsRepo.create(
    { id, eventId, title: input.title, url: material.url, deckId: material.deckId },
    { eventId, actorId: user.id, permission: "member" },
  );
  if (!material.deckId) await deferBackground(refreshTalkMaterialMeta(eventId));
  return c.json({ id }, 201);
});

talkMaterialRoutes.patch("/:id/talk-materials/:mid", zValidator("json", talkMaterialInput), async (c) => {
  if (!sameOrigin(c)) return c.json({ error: "forbidden_origin" }, 403);
  const eventId = c.req.param("id");
  const user = c.get("user");
  if (!(await canPost(eventId, user))) return c.json({ error: "forbidden" }, 403);
  const input = valid<TalkMaterialInput>(c, "json");
  const material = await resolveMaterial(input, user.id);
  if (!material) return c.json({ error: "deck_not_found" }, 404);
  const ok = await talkMaterialsRepo.update(
    c.req.param("mid"),
    { title: input.title, url: material.url, deckId: material.deckId },
    { eventId, actorId: user.id, permission: "member" },
  );
  if (!ok) return c.json({ error: "not_found" }, 404);
  if (!material.deckId) await deferBackground(refreshTalkMaterialMeta(eventId));
  return c.json({ ok: true });
});

talkMaterialRoutes.delete("/:id/talk-materials/:mid", async (c) => {
  if (!sameOrigin(c)) return c.json({ error: "forbidden_origin" }, 403);
  const eventId = c.req.param("id");
  if (!(await canPost(eventId, c.get("user")))) return c.json({ error: "forbidden" }, 403);
  const ok = await talkMaterialsRepo.remove(c.req.param("mid"), {
    eventId,
    actorId: c.get("user").id,
    permission: "member",
  });
  if (!ok) return c.json({ error: "not_found" }, 404);
  return c.json({ ok: true });
});

/** 運営がタイムテーブルのコマに付ける・外す。付けると、空いていればコマの資料 URL と登壇者も埋まる */
talkMaterialRoutes.put(
  "/:id/talk-materials/:mid/schedule-item",
  zValidator("json", attachTalkMaterialInput),
  async (c) => {
    if (!sameOrigin(c)) return c.json({ error: "forbidden_origin" }, 403);
    const eventId = c.req.param("id");
    if (!(await isEventManager(eventId, c.get("user")))) return c.json({ error: "forbidden" }, 403);
    const input = valid<AttachTalkMaterialInput>(c, "json");
    const ok = await talkMaterialsRepo.attach(c.req.param("mid"), input.scheduleItemId, {
      eventId,
      actorId: c.get("user").id,
      permission: "manager",
    });
    if (!ok) return c.json({ error: "not_found" }, 404);
    // コマの資料 URL が埋まったかもしれないので、コマの OG も取りに行く
    await deferBackground(refreshMaterialMeta(eventId));
    return c.json({ ok: true });
  },
);
