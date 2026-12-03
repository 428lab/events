import { Hono } from "hono";
import { localized } from "../lib/noticeText.js";
import type { Context } from "hono";
import {
  createAwardRankInput,
  createSpecialAwardInput,
  setAwardResultInput,
  updateAwardRankInput,
  updateSpecialAwardInput,
} from "@eventer/shared";
import type {
  AwardResultView,
  CreateAwardRankInput,
  CreateSpecialAwardInput,
  SetAwardResultInput,
  UpdateAwardRankInput,
  UpdateSpecialAwardInput,
} from "@eventer/shared";
import type { AppEnv } from "../types.js";
import { currentUser } from "../auth/session.js";
import { requireEventRole } from "../auth/roles.js";
import { isAppAdmin } from "../auth/admin.js";
import { valid, zValidator } from "../lib/validator.js";
import { eventsRepo } from "../db/repositories/events.js";
import { eventMembersRepo } from "../db/repositories/eventMembers.js";
import { awardsRepo } from "../db/repositories/awards.js";
import { entriesRepo } from "../db/repositories/entries.js";
import { notificationsRepo } from "../db/repositories/notifications.js";
import { scoresRepo } from "../db/repositories/scores.js";
import { eventStateRepo } from "../db/repositories/eventState.js";
import { publishEventState } from "./scoring.js";

export const awardRoutes = new Hono<AppEnv>();

async function canView(eventId: string, c: Context): Promise<boolean> {
  const event = await eventsRepo.findById(eventId);
  if (!event) return false;
  if (event.status === "published") return true;
  const user = await currentUser(c);
  if (!user) return false;
  if (await isAppAdmin(user)) return true;
  return Boolean(await eventMembersRepo.find(eventId, user.id));
}

/** 公開: 表彰内容（公開イベントは未ログイン可。集計値付き）。
 * eventRoutes のブランケット requireAuth を避けるため api に直接登録する。 */
export async function getEventAwards(c: Context) {
  const eventId = c.req.param("id")!;
  const event = await eventsRepo.findById(eventId);
  if (!event) return c.json({ error: "not_found" }, 404);
  if (!(await canView(eventId, c))) return c.json({ error: "forbidden" }, 403);

  const summary = await scoresRepo.summary(eventId, event.aggregateSelfEntry);
  const scoreByEntry = new Map(summary.entries.map((e) => [e.entryId, e]));
  const ranks = await awardsRepo.listRanks(eventId);
  const specials = await awardsRepo.listSpecials(eventId);
  const results: AwardResultView[] = (await awardsRepo.listResults(eventId)).map((r) => {
    const s = scoreByEntry.get(r.entry_id);
    return {
      id: r.id,
      entryId: r.entry_id,
      entryName: s?.entryName ?? "?",
      awardRankId: r.award_rank_id,
      specialAwardId: r.special_award_id,
      total: s?.total ?? 0,
      perCriterion: s?.perCriterion ?? {},
    };
  });
  return c.json({ ranks, specials, criteria: summary.criteria, results });
}

// 認証は /api/events/* の境界（routes/events.ts）で通っている。ここで重ねない (#472)

/* ランク賞 CRUD */
awardRoutes.post(
  "/:id/award-ranks",
  requireEventRole(["staff"]),
  zValidator("json", createAwardRankInput),
  async (c) =>
    c.json(
      {
        rank: await awardsRepo.createRank(
          c.req.param("id"),
          valid<CreateAwardRankInput>(c, "json"), {eventId:c.req.param("id")!,actorId:c.get("user").id,permission:"manager"}),
      },
      201,
    ),
);
awardRoutes.patch(
  "/:id/award-ranks/:rankId",
  requireEventRole(["staff"]),
  zValidator("json", updateAwardRankInput),
  async (c) => {
    const cur = await awardsRepo.findRank(c.req.param("rankId"));
    if (!cur || cur.eventId !== c.req.param("id")) {
      return c.json({ error: "not_found" }, 404);
    }
    const rank = await awardsRepo.updateRank(
      c.req.param("rankId"),
      valid<UpdateAwardRankInput>(c, "json"), {eventId:c.req.param("id")!,actorId:c.get("user").id,permission:"manager"});
    if (!rank) return c.json({ error: "not_found" }, 404);
    return c.json({ rank });
  },
);
awardRoutes.delete("/:id/award-ranks/:rankId", requireEventRole(["staff"]), async (c) => {
  const cur = await awardsRepo.findRank(c.req.param("rankId"));
  if (!cur || cur.eventId !== c.req.param("id")) {
    return c.json({ error: "not_found" }, 404);
  }
  await awardsRepo.deleteRank(c.req.param("rankId"), {eventId:c.req.param("id")!,actorId:c.get("user").id,permission:"manager"});
  return c.json({ ok: true });
});

/* 特別枠 CRUD */
awardRoutes.post(
  "/:id/special-awards",
  requireEventRole(["staff"]),
  zValidator("json", createSpecialAwardInput),
  async (c) =>
    c.json(
      {
        special: await awardsRepo.createSpecial(
          c.req.param("id"),
          valid<CreateSpecialAwardInput>(c, "json"), {eventId:c.req.param("id")!,actorId:c.get("user").id,permission:"manager"}),
      },
      201,
    ),
);
awardRoutes.patch(
  "/:id/special-awards/:specialId",
  requireEventRole(["staff"]),
  zValidator("json", updateSpecialAwardInput),
  async (c) => {
    const cur = await awardsRepo.findSpecial(c.req.param("specialId"));
    if (!cur || cur.eventId !== c.req.param("id")) {
      return c.json({ error: "not_found" }, 404);
    }
    const special = await awardsRepo.updateSpecial(
      c.req.param("specialId"),
      valid<UpdateSpecialAwardInput>(c, "json"), {eventId:c.req.param("id")!,actorId:c.get("user").id,permission:"manager"});
    if (!special) return c.json({ error: "not_found" }, 404);
    return c.json({ special });
  },
);
awardRoutes.delete(
  "/:id/special-awards/:specialId",
  requireEventRole(["staff"]),
  async (c) => {
    const cur = await awardsRepo.findSpecial(c.req.param("specialId"));
    if (!cur || cur.eventId !== c.req.param("id")) {
      return c.json({ error: "not_found" }, 404);
    }
    await awardsRepo.deleteSpecial(c.req.param("specialId"), {eventId:c.req.param("id")!,actorId:c.get("user").id,permission:"manager"});
    return c.json({ ok: true });
  },
);

/* 受賞者割当（ランク or 特別枠） */
awardRoutes.put(
  "/:id/award-results",
  requireEventRole(["staff"]),
  zValidator("json", setAwardResultInput),
  async (c) => {
    const eventId = c.req.param("id");
    const input = valid<SetAwardResultInput>(c, "json");
    // entryId は当該イベントの、いま使う種類のものに限定（null は解除なのでチェック不要。#9）
    if (input.entryId != null) {
      const entry = await entriesRepo.findActive(eventId, input.entryId);
      if (!entry) {
        return c.json({ error: "entry_not_found" }, 404);
      }
    }
    if (input.awardRankId) {
      const rank = await awardsRepo.findRank(input.awardRankId);
      if (!rank || rank.eventId !== eventId) {
        return c.json({ error: "rank_not_found" }, 404);
      }
      await awardsRepo.setRankWinner(eventId, input.awardRankId, input.entryId, {eventId:c.req.param("id")!,actorId:c.get("user").id,permission:"manager"});
    } else if (input.specialAwardId) {
      const special = await awardsRepo.findSpecial(input.specialAwardId);
      if (!special || special.eventId !== eventId) {
        return c.json({ error: "special_not_found" }, 404);
      }
      await awardsRepo.setSpecialWinner(eventId, input.specialAwardId, input.entryId, {eventId:c.req.param("id")!,actorId:c.get("user").id,permission:"manager"});
    } else {
      return c.json({ error: "rank_or_special_required" }, 400);
    }
    return c.json({ ok: true });
  },
);

/* 受賞者へアプリ内通知（staff のみ。発表後に明示的に押す＝ネタバレ防止） */
awardRoutes.post(
  "/:id/award-results/notify",
  requireEventRole(["staff"]),
  async (c) => {
    const eventId = c.req.param("id");
    const event = await eventsRepo.findById(eventId);
    if (!event) return c.json({ error: "not_found" }, 404);

    const ranks = await awardsRepo.listRanks(eventId);
    const specials = await awardsRepo.listSpecials(eventId);
    const rankName = new Map(ranks.map((r) => [r.id, r.name]));
    const specialName = new Map(specials.map((s) => [s.id, s.name]));
    const results = await awardsRepo.listResults(eventId);
    const link = `/events/${eventId}/results`;

    const notified = new Set<string>();
    for (const r of results) {
      const awardName = r.award_rank_id
        ? rankName.get(r.award_rank_id)
        : r.special_award_id
          ? specialName.get(r.special_award_id)
          : undefined;
      if (!awardName) continue;
      const entry = await entriesRepo.findById(r.entry_id);
      if (!entry) continue;
      for (const uid of entry.memberUserIds) {
        await notificationsRepo.create(
          uid,
          "award",
          localized("awardTitle"),
          localized("awardBody", { event: event.title, award: awardName }),
          link,
        );
        notified.add(uid);
      }
    }
    return c.json({ notified: notified.size });
  },
);

/* 表彰の段階発表。発表の合図は進行状態と同じ topic `event-state`（D-POLL-MIN 第5段階 D10。
 * 旧 awards-sync を畳んだ）。表彰画面は合図で state を取り直し、cursor が進んだら結果を取り直す */
awardRoutes.post("/:id/state/awards-advance", requireEventRole(["staff"]), async (c) => {
  const eventId = c.req.param("id");
  const cur = (await eventStateRepo.getOrInit(eventId)).awardsRevealCursor ?? 0;
  const state = await eventStateRepo.setAwardsCursor(eventId, cur + 1, {eventId:c.req.param("id")!,actorId:c.get("user").id,permission:"manager"});
  await publishEventState(eventId);
  return c.json(state);
});
awardRoutes.post("/:id/state/awards-reset", requireEventRole(["staff"]), async (c) => {
  const state = await eventStateRepo.setAwardsCursor(c.req.param("id"), 0, {eventId:c.req.param("id")!,actorId:c.get("user").id,permission:"manager"});
  await publishEventState(c.req.param("id"));
  return c.json(state);
});
