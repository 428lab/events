import { canViewEvent, eventResponseHeaders } from "../auth/eventAccess.js";
import { localized } from "../lib/noticeText.js";
import { Hono } from "hono";
import {
  createVenueOfferInput,
  respondVenueOfferInput,
  type CreateVenueOfferInput,
  type RespondVenueOfferInput,
} from "@eventer/shared";
import type { User } from "@eventer/shared";
import type { AppEnv } from "../types.js";
import { requireAuth } from "../auth/session.js";
import { isAppAdmin } from "../auth/admin.js";
import { valid, zValidator } from "../lib/validator.js";
import { venuesRepo, venueAdminsRepo, isVenueManager } from "../db/repositories/venues.js";
import { venueOffersRepo, type VenueOffer } from "../db/repositories/venueOffers.js";
import { eventsRepo } from "../db/repositories/events.js";
import { eventRequestsRepo } from "../db/repositories/eventRequests.js";
import { eventMembersRepo } from "../db/repositories/eventMembers.js";
import { notificationsRepo } from "../db/repositories/notifications.js";
import { usersRepo } from "../db/repositories/users.js";

/** 会場オファー (#53 PR2)。自由メッセージなしの定型アクション。
 * 連絡先は承諾成立後にのみ相互開示する */

export const venueOfferRoutes = new Hono<AppEnv>();
venueOfferRoutes.use("*", async(c,next)=>{ eventResponseHeaders(c,true); await next(); });
venueOfferRoutes.use("*", requireAuth);

/** イベントの主催者権限（staff or 作成者 or admin） */
async function isOrganizerOfEvent(
  eventId: string,
  user: User,
): Promise<boolean> {
  if (await isAppAdmin(user)) return true;
  const event = await eventsRepo.findById(eventId);
  if (!event) return false;
  if (event.createdBy === user.id) return true;
  const member = await eventMembersRepo.find(eventId, user.id);
  return member?.role === "staff";
}

/** オファー対象（イベント/たまご）の主催者側ユーザーID一覧（通知先）。
 * イベントは作成者＋staff全員（respond できる人と通知先を一致させる） */
async function organizerUserIds(offer: {
  eventId: string | null;
  requestId: string | null;
}): Promise<string[]> {
  if (offer.eventId) {
    const event = await eventsRepo.findById(offer.eventId);
    if (!event) return [];
    const staff = (await eventMembersRepo.listWithUsers(offer.eventId))
      .filter((m) => m.role === "staff")
      .map((m) => m.user.id);
    return [...new Set([event.createdBy, ...staff])];
  }
  if (offer.requestId) {
    const req = await eventRequestsRepo.findById(offer.requestId);
    return req ? [req.createdBy] : [];
  }
  return [];
}

/** 退会申請中（猶予期間 #250）か。usersRepo.findById は猶予期間中を除外するので
 * null＝「猶予期間中 or 存在しない」。会場オファーは承諾で連絡先・非公開住所を
 * 相互開示するため、当事者のどちらかが猶予期間中なら成立させない
 * （連絡先の値そのものは消さない。復帰すればそのまま再開できる） */
async function isUnavailableUser(userId: string): Promise<boolean> {
  return !(await usersRepo.findById(userId));
}

/** 猶予期間中を除いた主催者側 ID。空なら承諾できる相手が居ない */
async function activeOrganizerUserIds(offer: {
  eventId: string | null;
  requestId: string | null;
}): Promise<string[]> {
  const ids = await organizerUserIds(offer);
  const checked = await Promise.all(
    ids.map(async (id) => ((await isUnavailableUser(id)) ? null : id)),
  );
  return checked.filter((id): id is string => id !== null);
}

/** オファー作成（双方向）。
 * 会場オーナー → 会場募集中のイベント/たまごへ「提供できます」
 * 主催者 → 受付中の会場へ「使いたい」 */
venueOfferRoutes.post("/", zValidator("json", createVenueOfferInput), async (c) => {
  const input = valid<CreateVenueOfferInput>(c, "json");
  const user = c.get("user");

  const venue = await venuesRepo.findById(input.venueId);
  if (!venue) return c.json({ error: "venue_not_found" }, 404);
  // オーナーが退会申請中 (#250) の会場は新規オファーを受け付けない
  // （承諾するとオーナーの連絡先・非公開住所が猶予期間中に開示される）。
  // 公開一覧からも外しているので、直接APIを叩かれた場合の防波堤
  if (await isUnavailableUser(venue.ownerId)) {
    return c.json({ error: "venue_unavailable" }, 409);
  }

  // 対象（イベント or たまご）の確認
  let targetTitle = "";
  let venueWanted = false;
  if (input.eventId) {
    const event = await eventsRepo.findById(input.eventId);
    if (!event || !(await canViewEvent(event,user))) return c.json({error:"not_found"},404);
    if (event.status !== "published") {
      return c.json({ error: "event_not_found" }, 404);
    }
    targetTitle = event.title;
    venueWanted = event.venueWanted;
  } else {
    const req = await eventRequestsRepo.findById(input.requestId!);
    // メンバー限定たまごはオファー対象外（会場オーナーに存在を漏らさない）
    if (!req || req.status !== "open" || req.membersOnly) {
      return c.json({ error: "request_not_found" }, 404);
    }
    targetTitle = req.title;
    venueWanted = req.venueWanted;
  }

  const isVenueOwner = await isVenueManager(venue.id, user.id);
  const isOrganizer = input.eventId
    ? await isOrganizerOfEvent(input.eventId, user)
    : (await eventRequestsRepo.findById(input.requestId!))?.createdBy ===
        user.id || (await isAppAdmin(user));

  if (isVenueOwner && isOrganizer) {
    return c.json({ error: "self_match" }, 400);
  }

  let direction: VenueOffer["direction"];
  /** venue_to_event のときの通知先（＝承諾できる主催者側）。猶予期間中を除く */
  let organizerTargets: string[] = [];
  if (isVenueOwner) {
    // 会場側からの提供オファーは「会場探しています」の相手にのみ・受付中の会場のみ
    if (!venueWanted) return c.json({ error: "not_wanted" }, 409);
    if (venue.status !== "open") return c.json({ error: "venue_closed" }, 409);
    // 主催者側が全員退会申請中 (#250) なら承諾できる相手が居ない。
    // 承諾されると主催者の連絡先が会場側に開示されるので入口で止める
    organizerTargets = await activeOrganizerUserIds({
      eventId: input.eventId ?? null,
      requestId: input.requestId ?? null,
    });
    if (organizerTargets.length === 0) {
      return c.json({ error: "target_unavailable" }, 409);
    }
    direction = "venue_to_event";
  } else if (isOrganizer) {
    if (venue.status !== "open") return c.json({ error: "venue_closed" }, 409);
    direction = "event_to_venue";
  } else {
    return c.json({ error: "forbidden" }, 403);
  }

  // 同一ペアの重複オファー防止
  if (
    await venueOffersRepo.findActive(
      input.venueId,
      input.eventId ?? null,
      input.requestId ?? null,
    )
  ) {
    return c.json({ error: "already_offered" }, 409);
  }
  // 辞退直後の再オファーはスパムになるためクールダウン（7日）
  const declinedAt = await venueOffersRepo.lastDeclinedAt(
    input.venueId,
    input.eventId ?? null,
    input.requestId ?? null,
    user.id,
  );
  if (declinedAt && Date.now() - declinedAt < 7 * 24 * 60 * 60 * 1000) {
    return c.json({ error: "declined_recently" }, 429);
  }

  const offer = await venueOffersRepo.create({
    venueId: input.venueId,
    eventId: input.eventId ?? null,
    requestId: input.requestId ?? null,
    direction,
    organizerContact: direction === "event_to_venue" ? (input.contact ?? "") : "",
    createdBy: user.id,
  });

  if (!offer) return c.json({error:"access_changed"},409);
  // 受け手へ通知
  const link = input.eventId
    ? `/events/${input.eventId}`
    : `/requests/${input.requestId}`;
  if (direction === "venue_to_event") {
    await notificationsRepo.createForMany(
      organizerTargets.filter((id) => id !== user.id),
      "venue_offer",
      localized("venueOfferTitle"),
      localized("venueOfferBody", { target: targetTitle, venue: venue.name }),
      link, undefined, { eventId: input.eventId },
    );
  } else {
    // 運営（オーナー＋管理者）全員へ通知
    const managers = [
      venue.ownerId,
      ...(await venueAdminsRepo.list(venue.id)).map((a) => a.id),
    ];
    await notificationsRepo.createForMany(
      managers.filter((id) => id !== user.id),
      "venue_offer",
      localized("venueRequestTitle"),
      localized("venueRequestBody", { target: targetTitle, venue: venue.name }),
      `/venues/${venue.id}`, undefined, { eventId: input.eventId },
    );
  }
  return c.json({ offer }, 201);
});

/** 受け手だけが承諾/辞退できる */
venueOfferRoutes.post(
  "/:id/respond",
  zValidator("json", respondVenueOfferInput),
  async (c) => {
    const offer = await venueOffersRepo.findById(c.req.param("id"));
    if (!offer) return c.json({ error: "not_found" }, 404);
    const user = c.get("user");
    if (offer.eventId) {
      const event=await eventsRepo.findById(offer.eventId);
      if (!event || !(await canViewEvent(event,user))) return c.json({error:"not_found"},404);
    }
    if (offer.status !== "pending") return c.json({ error: "already_responded" }, 409);

    // 受け手 = オファー方向の反対側
    const isReceiver =
      offer.direction === "venue_to_event"
        ? offer.eventId
          ? await isOrganizerOfEvent(offer.eventId, user)
          : (await eventRequestsRepo.findById(offer.requestId!))?.createdBy ===
              user.id || (await isAppAdmin(user))
        : (await isVenueManager(offer.venueId, user.id)) || (await isAppAdmin(user));
    if (!isReceiver) return c.json({ error: "forbidden" }, 403);

    const input = valid<RespondVenueOfferInput>(c, "json");
    const accepted = input.action === "accept";
    // 承諾＝連絡先と非公開住所の相互開示。相手方が退会申請中 (#250) なら
    // 猶予期間中に新たな個人情報開示が起きてしまうので成立させない。
    // 見送り（辞退）は開示を伴わないのでいつでもできる
    if (accepted) {
      const venueOwnerId = await venuesRepo.ownerId(offer.venueId);
      const counterparties = [offer.createdBy, ...(venueOwnerId ? [venueOwnerId] : [])];
      for (const id of new Set(counterparties)) {
        if (await isUnavailableUser(id)) {
          return c.json({ error: "counterparty_unavailable" }, 409);
        }
      }
    }
    // 主催者が承諾する側（venue_to_event）なら連絡先を添えられる
    const changed=await venueOffersRepo.respond(
      offer.id,
      accepted ? "accepted" : "declined",
      offer.direction === "venue_to_event" ? (input.contact ?? "") : undefined, user.id,
    );

    if (!changed) return c.json({error:"access_changed"},409);
    // オファーした側へ結果通知
    const venue = await venuesRepo.findById(offer.venueId);
    if (offer.createdBy !== user.id) {
      await notificationsRepo.create(
        offer.createdBy,
        "venue_offer_result",
        localized(accepted ? "venueOfferAcceptedTitle" : "venueOfferDeclinedTitle"),
        venue ? localized("venueOfferResultBody", { venue: venue.name }) : "",
        accepted
          ? offer.eventId
            ? `/events/${offer.eventId}`
            : `/requests/${offer.requestId}`
          : "", undefined, { eventId: offer.eventId ?? undefined },
      );
    }
    return c.json({ ok: true, status: accepted ? "accepted" : "declined" });
  },
);

/** オファーの充実化（相手方の情報＋成立時のみ連絡先） */
async function enrich(offer: VenueOffer, forVenueSide: boolean, viewer: User) {
  const accepted = offer.status === "accepted";
  // 成立後の主催者側にのみ連絡先・非公開住所を含む full ビューを引く（それ以外は公開ビュー1回）
  const revealVenue = !forVenueSide && accepted;
  const venueFull = revealVenue
    ? await venuesRepo.findByIdFull(offer.venueId)
    : null;
  const venue = venueFull ?? (await venuesRepo.findById(offer.venueId));
  const event = offer.eventId ? await eventsRepo.findById(offer.eventId) : null;
  const request = offer.requestId
    ? await eventRequestsRepo.findById(offer.requestId)
    : null;
  const visible = !offer.eventId || Boolean(event && await canViewEvent(event,viewer));
  return {
    ...offer,
    ...(!visible ? { eventId:null,createdBy:"" } : {}),
    // 主催者側の連絡先は成立後・会場側にのみ
    organizerContact: visible && forVenueSide && accepted ? offer.organizerContact : "",
    venue: venue ? { id: venue.id, name: venue.name, area: venue.area } : null,
    event: visible && event ? { id: event.id, title: event.title } : null,
    request: request ? { id: request.id, title: request.title } : null,
    // 会場の連絡先・住所は成立後・主催者側にのみ
    venueContact: venueFull?.contact ?? "",
    venueAddress: venueFull?.address ?? "",
  };
}

/** 会場に関するオファー一覧（会場オーナーのみ） */
venueOfferRoutes.get("/for-venue/:venueId", async (c) => {
  const venueId = c.req.param("venueId");
  const ownerId = await venuesRepo.ownerId(venueId);
  if (!ownerId) return c.json({ error: "not_found" }, 404);
  const user = c.get("user");
  if (!(await isVenueManager(venueId, user.id)) && !(await isAppAdmin(user))) {
    return c.json({ error: "forbidden" }, 403);
  }
  const offers = await venueOffersRepo.listByVenue(venueId);
  return c.json({
    offers: await Promise.all(offers.map((o) => enrich(o, true, user))),
  });
});

/** イベントに関するオファー一覧（主催者のみ） */
venueOfferRoutes.get("/for-event/:eventId", async (c) => {
  const eventId = c.req.param("eventId");
  const event=await eventsRepo.findById(eventId);
  if (!event || !(await canViewEvent(event,c.get("user")))) return c.json({error:"not_found"},404);
  if (!(await isOrganizerOfEvent(eventId, c.get("user")))) {
    return c.json({ error: "forbidden" }, 403);
  }
  const offers = await venueOffersRepo.listByEvent(eventId);
  return c.json({
    offers: await Promise.all(offers.map((o) => enrich(o, false, c.get("user")))),
  });
});

/** たまごに関するオファー一覧（投稿者のみ） */
venueOfferRoutes.get("/for-request/:requestId", async (c) => {
  const req = await eventRequestsRepo.findById(c.req.param("requestId"));
  if (!req) return c.json({ error: "not_found" }, 404);
  const user = c.get("user");
  if (req.createdBy !== user.id && !(await isAppAdmin(user))) {
    return c.json({ error: "forbidden" }, 403);
  }
  const offers = await venueOffersRepo.listByRequest(req.id);
  return c.json({
    offers: await Promise.all(offers.map((o) => enrich(o, false, c.get("user")))),
  });
});
