import { SELF, env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { TalkMaterialsResponse } from "@eventer/shared";

/** 参加者が各自出す発表資料（docs/talk-materials.md）。飛び込みLTのように、タイムテーブルに
 * 紐付いていない人も参加確定なら出せる。直す・消すは本人と運営。運営はコマに付けられる。 */

const BASE = "https://example.com";
const headers = (cookie?: string) => ({ "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) });

async function makeUser(): Promise<{ userId: string; cookie: string }> {
  const userId = crypto.randomUUID();
  const sid = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO user (id, discord_id, username, global_name, avatar_url, created_at) VALUES (?, ?, ?, ?, NULL, ?)")
    .bind(userId, `nostr:${userId}`, `u_${userId.slice(0, 8)}`, `名前${userId.slice(0, 4)}`, Date.now()).run();
  await env.DB.prepare("INSERT INTO session (id, user_id, expires_at) VALUES (?, ?, ?)").bind(sid, userId, Date.now() + 86400000).run();
  return { userId, cookie: `eventer_session=${sid}` };
}

async function addMember(eventId: string, userId: string, role: "participant" | "staff", status = "confirmed"): Promise<void> {
  await env.DB.prepare("INSERT INTO event_member (id, event_id, user_id, role, slot_id, status, attended, created_at) VALUES (?, ?, ?, ?, NULL, ?, 0, ?)")
    .bind(crypto.randomUUID(), eventId, userId, role, status, Date.now()).run();
}

async function fixture(status = "published") {
  const staff = await makeUser();
  const walkIn = await makeUser();
  const other = await makeUser();
  const waiting = await makeUser();
  const outsider = await makeUser();
  const eventId = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO event (id, title, description, starts_at, ends_at, venue_type, participation_type, status, created_by, created_at) VALUES (?, 'LT', '', ?, ?, 'online', 'individual', ?, ?, ?)")
    .bind(eventId, Date.now() - 200000, Date.now() - 100000, status, staff.userId, Date.now()).run();
  await addMember(eventId, staff.userId, "staff");
  await addMember(eventId, walkIn.userId, "participant");
  await addMember(eventId, other.userId, "participant");
  await addMember(eventId, waiting.userId, "participant", "waitlist");
  const slot = crypto.randomUUID();
  const filled = crypto.randomUUID();
  for (const [id, title, url, speaker] of [[slot, "LT枠", "", null], [filled, "基調", "https://example.org/keynote", staff.userId]] as const) {
    await env.DB.prepare("INSERT INTO event_schedule_item (id, event_id, title, description, duration_min, starts_at, speaker_user_id, speaker_name, material_url, sort_order, created_at, visibility) VALUES (?, ?, ?, '', 10, NULL, ?, '', ?, 0, ?, 'public')")
      .bind(id, eventId, title, speaker, url, Date.now()).run();
  }
  const deckId = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO deck (id, slug, owner_id, title, content, created_at, updated_at, og_image_version) VALUES (?, ?, ?, 'LT資料', '{\"slides\":[]}', 1, 1, 77)")
    .bind(deckId, `slug${deckId.slice(0, 8)}`, walkIn.userId).run();
  return { eventId, staff, walkIn, other, waiting, outsider, slot, filled, deckId, deckSlug: `slug${deckId.slice(0, 8)}` };
}

const post = (eventId: string, cookie: string, body: unknown) =>
  SELF.fetch(`${BASE}/api/events/${eventId}/talk-materials`, { method: "POST", headers: headers(cookie), body: JSON.stringify(body) });
const list = async (eventId: string, cookie?: string) =>
  (await (await SELF.fetch(`${BASE}/api/events/${eventId}/talk-materials`, { headers: cookie ? { cookie } : undefined })).json()) as TalkMaterialsResponse;

describe("発表資料を出す", () => {
  it("参加確定なら誰でも出せる（自分のスライドか https の URL）。順番待ち・非メンバーは 403、http や javascript: は 400", async () => {
    const f = await fixture();
    expect((await post(f.eventId, f.walkIn.cookie, { title: "飛び込みLT", deckSlug: f.deckSlug })).status).toBe(201);
    expect((await post(f.eventId, f.other.cookie, { title: "外部資料", url: "https://example.org/slides" })).status).toBe(201);
    expect((await post(f.eventId, f.waiting.cookie, { title: "x", url: "https://example.org/a" })).status).toBe(403);
    expect((await post(f.eventId, f.outsider.cookie, { title: "x", url: "https://example.org/a" })).status).toBe(403);
    expect((await post(f.eventId, f.other.cookie, { title: "x", url: "http://example.org/a" })).status).toBe(400);
    expect((await post(f.eventId, f.other.cookie, { title: "x", url: "javascript:alert(1)" })).status).toBe(400);
    // 他人のスライドは選べない
    expect((await post(f.eventId, f.other.cookie, { title: "x", deckSlug: f.deckSlug })).status).toBe(404);

    const res = await list(f.eventId);
    expect(res.canPost).toBe(false);
    expect(res.materials.map((m) => m.title)).toEqual(["飛び込みLT", "外部資料"]);
    const lt = res.materials[0]!;
    expect(lt.url).toMatch(new RegExp(`/d/${f.deckSlug}$`));
    // events lab のスライドはその OG 画像をサムネにする
    expect(lt.ogImage).toBe(`/api/decks/${f.deckId}/og-image?v=77`);
    expect(lt.poster.id).toBe(f.walkIn.userId);
    expect(lt.mine).toBe(false);
    expect((await list(f.eventId, f.walkIn.cookie)).materials[0]!.mine).toBe(true);
    expect((await list(f.eventId, f.walkIn.cookie)).canPost).toBe(true);
  });

  it("直す・消すは本人と運営だけ", async () => {
    const f = await fixture();
    await post(f.eventId, f.walkIn.cookie, { title: "飛び込みLT", deckSlug: f.deckSlug });
    const id = (await list(f.eventId)).materials[0]!.id;
    const patch = (cookie: string, body: unknown) =>
      SELF.fetch(`${BASE}/api/events/${f.eventId}/talk-materials/${id}`, { method: "PATCH", headers: headers(cookie), body: JSON.stringify(body) });
    const del = (cookie: string) => SELF.fetch(`${BASE}/api/events/${f.eventId}/talk-materials/${id}`, { method: "DELETE", headers: headers(cookie) });
    expect((await patch(f.other.cookie, { title: "乗っ取り", url: "https://example.org/x" })).status).toBe(404);
    expect((await del(f.other.cookie)).status).toBe(404);
    expect((await patch(f.walkIn.cookie, { title: "飛び込みLT（改）", url: "https://example.org/new" })).status).toBe(200);
    expect((await list(f.eventId)).materials[0]).toMatchObject({ title: "飛び込みLT（改）", url: "https://example.org/new" });
    expect((await del(f.staff.cookie)).status).toBe(200);
    expect((await list(f.eventId)).materials).toEqual([]);
  });

  it("運営がコマに付けると、空のコマには資料 URL と登壇者が入る。埋まっているコマは上書きしない", async () => {
    const f = await fixture();
    await post(f.eventId, f.walkIn.cookie, { title: "飛び込みLT", deckSlug: f.deckSlug });
    const id = (await list(f.eventId)).materials[0]!.id;
    const attach = (cookie: string, scheduleItemId: string | null) =>
      SELF.fetch(`${BASE}/api/events/${f.eventId}/talk-materials/${id}/schedule-item`, { method: "PUT", headers: headers(cookie), body: JSON.stringify({ scheduleItemId }) });
    expect((await attach(f.walkIn.cookie, f.slot)).status).toBe(403);
    expect((await attach(f.staff.cookie, f.slot)).status).toBe(200);
    const slot = await env.DB.prepare("SELECT material_url, speaker_user_id FROM event_schedule_item WHERE id = ?").bind(f.slot).first<{ material_url: string; speaker_user_id: string }>();
    expect(slot?.material_url).toMatch(new RegExp(`/d/${f.deckSlug}$`));
    expect(slot?.speaker_user_id).toBe(f.walkIn.userId);
    expect((await list(f.eventId)).materials[0]!.scheduleItem).toEqual({ id: f.slot, title: "LT枠" });

    expect((await attach(f.staff.cookie, f.filled)).status).toBe(200);
    const kept = await env.DB.prepare("SELECT material_url, speaker_user_id FROM event_schedule_item WHERE id = ?").bind(f.filled).first<{ material_url: string; speaker_user_id: string }>();
    expect(kept).toEqual({ material_url: "https://example.org/keynote", speaker_user_id: f.staff.userId });
  });

  it("一覧はイベントを見られる人だけ（下書きは非メンバーに 404）", async () => {
    const f = await fixture("draft");
    await post(f.eventId, f.walkIn.cookie, { title: "飛び込みLT", deckSlug: f.deckSlug });
    expect((await SELF.fetch(`${BASE}/api/events/${f.eventId}/talk-materials`, { headers: { cookie: f.outsider.cookie } })).status).toBe(404);
    expect((await list(f.eventId, f.other.cookie)).materials).toHaveLength(1);
  });
});
