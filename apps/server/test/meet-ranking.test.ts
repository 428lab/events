import { SELF, env } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import type { MeetRankingLive } from "@eventer/shared";

const BASE = "https://example.com";

/**
 * 参加者向けの出会いランキング (#418)。
 *
 * ここで固定したい契約は docs/meet-ranking.md §3.8 の門:
 * - off のイベント・非メンバー・未確定メンバーは、**存在しないイベントと同一の 404**
 * - anonymous はサーバー応答に個人を指す値（userId・名前・アバター）を一切含まない
 * - named のときだけ名前が返る
 * - スタッフ運営用の /meets/ranking は設定に従わない（現状維持）
 */

async function makeUser(): Promise<{
  userId: string;
  username: string;
  cookie: string;
}> {
  const uid = crypto.randomUUID();
  const sid = crypto.randomUUID();
  const username = `r_${uid.slice(0, 8)}`;
  await env.DB.prepare(
    "INSERT INTO user (id, discord_id, username, global_name, avatar_url, created_at) VALUES (?, ?, ?, ?, NULL, ?)",
  )
    .bind(uid, `nostr:${uid}`, username, `表示名_${username}`, Date.now())
    .run();
  await env.DB.prepare(
    "INSERT INTO session (id, user_id, expires_at) VALUES (?, ?, ?)",
  )
    .bind(sid, uid, Date.now() + 86400000)
    .run();
  return { userId: uid, username, cookie: `eventer_session=${sid}` };
}

/** イベント行を直接作る（公開・開催中）。meetRanking 列だけがこのテストの主役 */
async function insertEvent(
  ownerId: string,
  meetRanking: "off" | "anonymous" | "named" | "blind",
): Promise<string> {
  const id = crypto.randomUUID();
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO event (id, title, starts_at, ends_at, venue_type, status, scheduling, meet_ranking, created_by, created_at)
     VALUES (?, ?, ?, ?, 'offline', 'published', 0, ?, ?, ?)`,
  )
    .bind(
      id,
      `ランキングE2E_${id.slice(0, 6)}`,
      now - 3600_000,
      now + 3600_000,
      meetRanking,
      ownerId,
      now,
    )
    .run();
  return id;
}

async function addMember(
  eventId: string,
  userId: string,
  role: "participant" | "staff" = "participant",
  status = "confirmed",
): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO event_member (id, event_id, user_id, role, slot_id, status, attended, created_at) VALUES (?, ?, ?, ?, NULL, ?, 0, ?)",
  )
    .bind(crypto.randomUUID(), eventId, userId, role, status, Date.now())
    .run();
}

async function insertMeet(
  eventId: string,
  a: string,
  b: string,
): Promise<void> {
  const [low, high] = a < b ? [a, b] : [b, a];
  await env.DB.prepare(
    "INSERT INTO event_meet (id, event_id, user_low, user_high, created_at) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(crypto.randomUUID(), eventId, low, high, Date.now())
    .run();
}

function liveUrl(eventId: string): string {
  return `${BASE}/api/events/${eventId}/meets/ranking/live`;
}

/** 出会いの分布を作る: a=3件, b=2件, c=2件, d=1件（同率2位が2人） */
async function seedRanking(eventId: string): Promise<{
  a: Awaited<ReturnType<typeof makeUser>>;
  b: Awaited<ReturnType<typeof makeUser>>;
  c: Awaited<ReturnType<typeof makeUser>>;
  d: Awaited<ReturnType<typeof makeUser>>;
}> {
  const [a, b, c, d] = await Promise.all([
    makeUser(),
    makeUser(),
    makeUser(),
    makeUser(),
  ]);
  for (const u of [a, b, c, d]) await addMember(eventId, u.userId);
  await insertMeet(eventId, a.userId, b.userId);
  await insertMeet(eventId, a.userId, c.userId);
  await insertMeet(eventId, a.userId, d.userId);
  await insertMeet(eventId, b.userId, c.userId);
  return { a, b, c, d };
}

describe("出会いランキング live API (#418)", () => {
  it("off のイベントは、存在しないイベントと同一の 404 を返す（存在ごと隠す）", async () => {
    const owner = await makeUser();
    const eventId = await insertEvent(owner.userId, "off");
    const me = await makeUser();
    await addMember(eventId, me.userId);
    await insertMeet(eventId, me.userId, owner.userId);

    const offRes = await SELF.fetch(liveUrl(eventId), {
      headers: { cookie: me.cookie },
    });
    const missingRes = await SELF.fetch(liveUrl(crypto.randomUUID()), {
      headers: { cookie: me.cookie },
    });
    expect(offRes.status).toBe(404);
    expect(missingRes.status).toBe(404);
    // ステータスだけでなくボディも同一（外から設定の有無を判別できないこと）
    expect(await offRes.json()).toEqual(await missingRes.json());
  });

  it("非メンバー・未確定メンバーも同じ 404（機能の存在を見せない）。未ログインは 401", async () => {
    const owner = await makeUser();
    const eventId = await insertEvent(owner.userId, "named");
    await addMember(eventId, owner.userId, "staff");

    const outsider = await makeUser();
    const outsiderRes = await SELF.fetch(liveUrl(eventId), {
      headers: { cookie: outsider.cookie },
    });
    expect(outsiderRes.status).toBe(404);

    const pending = await makeUser();
    await addMember(eventId, pending.userId, "participant", "pending");
    const pendingRes = await SELF.fetch(liveUrl(eventId), {
      headers: { cookie: pending.cookie },
    });
    expect(pendingRes.status).toBe(404);
    // 404 のボディも存在しないイベントと同一
    const missingRes = await SELF.fetch(liveUrl(crypto.randomUUID()), {
      headers: { cookie: outsider.cookie },
    });
    expect(await outsiderRes.json()).toEqual(await missingRes.json());

    const anonRes = await SELF.fetch(liveUrl(eventId));
    expect(anonRes.status).toBe(401);
  });

  it("named: 名前入りの上位と競技順位（同数は同順位、次は人数分飛ぶ）を返す", async () => {
    const owner = await makeUser();
    const eventId = await insertEvent(owner.userId, "named");
    const { a, b, c, d } = await seedRanking(eventId);

    const res = await SELF.fetch(liveUrl(eventId), {
      headers: { cookie: d.cookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as MeetRankingLive;
    expect(body.mode).toBe("named");
    if (body.mode !== "named") return;

    // a=3件が1位、b/c=2件が同率2位、d=1件は4位（3位は飛ぶ）
    expect(body.ranking.map((r) => [r.rank, r.count])).toEqual([
      [1, 3],
      [2, 2],
      [2, 2],
      [4, 1],
    ]);
    expect(body.ranking[0].userId).toBe(a.userId);
    expect(body.ranking[0].name).toBe(`表示名_${a.username}`);
    // 同率内は username 昇順で安定（ポーリングのたびに入れ替わらない）
    const tie = [body.ranking[1], body.ranking[2]];
    expect(tie.map((r) => r.userId).sort()).toEqual(
      [b.userId, c.userId].sort(),
    );
    expect(tie[0].username < tie[1].username).toBe(true);

    expect(body.totalRanked).toBe(4);
    // 呼び出した本人（d）の順位
    expect(body.me).toEqual({ rank: 4, count: 1 });
  });

  it("anonymous: 件数ごとの集約だけを返し、個人を指す値を一切含まない。me は本人にだけ返る", async () => {
    const owner = await makeUser();
    const eventId = await insertEvent(owner.userId, "anonymous");
    const { a, b, c, d } = await seedRanking(eventId);

    const res = await SELF.fetch(liveUrl(eventId), {
      headers: { cookie: b.cookie },
    });
    expect(res.status).toBe(200);
    const raw = await res.text();
    const body = JSON.parse(raw) as MeetRankingLive;
    expect(body.mode).toBe("anonymous");
    if (body.mode !== "anonymous") return;

    // 3件×1人 → 1位 / 2件×2人 → 2位 / 1件×1人 → 4位
    expect(body.ranking).toEqual([
      { rank: 1, count: 3, people: 1 },
      { rank: 2, count: 2, people: 2 },
      { rank: 4, count: 1, people: 1 },
    ]);
    expect(body.totalRanked).toBe(4);
    // 本人自身の順位・件数は匿名でも返す（他人のものは返さない）
    expect(body.me).toEqual({ rank: 2, count: 2 });

    // 応答のどこにも個人を指す値が無いこと（行の形だけでなく応答全体で確かめる）
    for (const u of [a, b, c, d, owner]) {
      expect(raw).not.toContain(u.userId);
      expect(raw).not.toContain(u.username);
      expect(raw).not.toContain(`表示名_${u.username}`);
    }
  });

  it("出会いが1件も無いイベントでは空のランキングと me=null を返す", async () => {
    const owner = await makeUser();
    const eventId = await insertEvent(owner.userId, "named");
    const me = await makeUser();
    await addMember(eventId, me.userId);

    const res = await SELF.fetch(liveUrl(eventId), {
      headers: { cookie: me.cookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as MeetRankingLive;
    expect(body.ranking).toEqual([]);
    expect(body.totalRanked).toBe(0);
    expect(body.me).toBeNull();
  });

  it("スタッフ運営用の /meets/ranking は設定 off でも従来どおり名前入りで返る（現状維持）", async () => {
    const owner = await makeUser();
    const eventId = await insertEvent(owner.userId, "off");
    await addMember(eventId, owner.userId, "staff");
    const { a } = await seedRanking(eventId);

    const res = await SELF.fetch(
      `${BASE}/api/events/${eventId}/meets/ranking`,
      { headers: { cookie: owner.cookie } },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ranking: { userId: string; count: number }[];
    };
    expect(body.ranking[0].userId).toBe(a.userId);
    expect(body.ranking[0].count).toBe(3);
  });

  it("設定はイベント編集（PATCH）で保存でき、イベント取得に載る", async () => {
    const owner = await makeUser();
    const eventId = await insertEvent(owner.userId, "off");
    await addMember(eventId, owner.userId, "staff");

    const patch = await SELF.fetch(`${BASE}/api/events/${eventId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: owner.cookie },
      body: JSON.stringify({ meetRanking: "named" }),
    });
    expect(patch.status).toBe(200);

    const got = await SELF.fetch(`${BASE}/api/events/${eventId}`, {
      headers: { cookie: owner.cookie },
    });
    const { event } = (await got.json()) as {
      event: { meetRanking: string };
    };
    expect(event.meetRanking).toBe("named");
  });
});

/** ランキングの画面に出す説明（任意。オーナー依頼 2026-11-25「上位x人に素敵なプレゼント！とか」） */
describe("出会いランキングの説明", () => {
  const patch = (eventId: string, cookie: string, body: unknown) =>
    SELF.fetch(`${BASE}/api/events/${eventId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    });

  it("編集で保存でき、イベントとランキングの応答に文字のまま載る。200字を超えると 400", async () => {
    const owner = await makeUser();
    const eventId = await insertEvent(owner.userId, "named");
    await addMember(eventId, owner.userId, "staff");
    const note = "  上位3人に素敵なプレゼント！\n<b>受付</b>で受け取ってください  ";

    expect((await patch(eventId, owner.cookie, { meetRankingNote: note })).status).toBe(200);
    const { event } = (await (await SELF.fetch(`${BASE}/api/events/${eventId}`, { headers: { cookie: owner.cookie } })).json()) as {
      event: { meetRankingNote: string };
    };
    // 前後の空白だけ落とし、改行と記号はそのまま（画面は文字として出す）
    expect(event.meetRankingNote).toBe("上位3人に素敵なプレゼント！\n<b>受付</b>で受け取ってください");
    const live = (await (await SELF.fetch(liveUrl(eventId), { headers: { cookie: owner.cookie } })).json()) as MeetRankingLive;
    expect(live.note).toBe(event.meetRankingNote);

    expect((await patch(eventId, owner.cookie, { meetRankingNote: "あ".repeat(201) })).status).toBe(400);
    expect((await patch(eventId, owner.cookie, { meetRankingNote: "あ".repeat(200) })).status).toBe(200);
  });

  it("ランキングをオフにすると、説明があってもランキングの応答ごと出さない（404）", async () => {
    const owner = await makeUser();
    const eventId = await insertEvent(owner.userId, "named");
    await addMember(eventId, owner.userId, "staff");
    expect((await patch(eventId, owner.cookie, { meetRankingNote: "上位3人にプレゼント" })).status).toBe(200);
    expect((await patch(eventId, owner.cookie, { meetRanking: "off" })).status).toBe(200);
    expect((await SELF.fetch(liveUrl(eventId), { headers: { cookie: owner.cookie } })).status).toBe(404);
  });
});

/**
 * 目隠しモード（オーナー依頼 2026-11-27）。明かしていない人の名前・userId・アバターは
 * 誰にも（運営にも）返さない。運営が順位を指定して明かすと、その人は全員に見える
 * （「１回開くとみんなにも見える」）。
 */
describe("出会いランキングの目隠し", () => {
  const reveal = (eventId: string, cookie: string, body: unknown) =>
    SELF.fetch(`${BASE}/api/events/${eventId}/meets/ranking/reveal`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, Origin: BASE },
      body: JSON.stringify(body),
    });
  const live = async (eventId: string, cookie: string) => {
    const res = await SELF.fetch(liveUrl(eventId), { headers: { cookie } });
    expect(res.status).toBe(200);
    return res.text();
  };

  it("明かしていない人は順位と件数だけで、誰を指す値も返さない（運営にも）。明かした人は全員に名前が見える", async () => {
    const owner = await makeUser();
    const eventId = await insertEvent(owner.userId, "blind");
    await addMember(eventId, owner.userId, "staff");
    const { a, b, c, d } = await seedRanking(eventId);

    for (const viewer of [b, owner]) {
      const raw = await live(eventId, viewer.cookie);
      const body = JSON.parse(raw) as MeetRankingLive;
      expect(body.mode).toBe("blind");
      if (body.mode !== "blind") return;
      expect(body.ranking).toEqual([
        { rank: 1, count: 3, revealed: false },
        { rank: 2, count: 2, revealed: false },
        { rank: 2, count: 2, revealed: false },
        { rank: 4, count: 1, revealed: false },
      ]);
      expect(body.canReveal).toBe(viewer === owner);
      for (const u of [a, b, c, d]) {
        expect(raw).not.toContain(u.userId);
        expect(raw).not.toContain(u.username);
      }
    }
    // 本人自身の順位は目隠しでも返す
    expect((JSON.parse(await live(eventId, b.cookie)) as MeetRankingLive).me).toEqual({ rank: 2, count: 2 });

    // 運営が「1位」を指定して明かすと、参加者の応答にもその人だけ名前が出る
    expect((await reveal(eventId, owner.cookie, { action: "rank", rank: 1 })).status).toBe(200);
    const after = await live(eventId, d.cookie);
    expect(after).toContain(a.userId);
    expect(after).toContain(`表示名_${a.username}`);
    for (const u of [b, c, d]) expect(after).not.toContain(u.userId);
  });

  it("運営だけが明かせる。同順位は一緒に明かす。次・全員・目隠しに戻すが効き、目隠し以外のモードでは 409", async () => {
    const owner = await makeUser();
    const eventId = await insertEvent(owner.userId, "blind");
    await addMember(eventId, owner.userId, "staff");
    const { a, b, c, d } = await seedRanking(eventId);
    const shown = async () => {
      const body = JSON.parse(await live(eventId, d.cookie)) as MeetRankingLive;
      return body.mode === "blind" ? body.ranking.filter((r) => r.revealed).map((r) => (r.revealed ? r.userId : "")) : [];
    };

    expect((await reveal(eventId, d.cookie, { action: "all" })).status).toBe(403);
    expect(await shown()).toEqual([]);

    // 同率2位（b と c）は「2位」を押すと2人とも出る
    expect(await (await reveal(eventId, owner.cookie, { action: "rank", rank: 2 })).json()).toMatchObject({ changed: 2 });
    expect((await shown()).sort()).toEqual([b.userId, c.userId].sort());
    // 次は、まだ出ていないうちのいちばん下の順位（4位の d）
    expect(await (await reveal(eventId, owner.cookie, { action: "next" })).json()).toEqual({ changed: 1 });
    expect(await shown()).toContain(d.userId);
    // もう1回押すと隠す（同率2位は2人とも戻る）。隠れている順位を hide しても何も変わらない
    expect(await (await reveal(eventId, owner.cookie, { action: "hide", rank: 2 })).json()).toEqual({ changed: 2 });
    expect(await shown()).toEqual([d.userId]);
    expect(await (await reveal(eventId, owner.cookie, { action: "hide", rank: 1 })).json()).toEqual({ changed: 0 });
    expect(await (await reveal(eventId, owner.cookie, { action: "all" })).json()).toEqual({ changed: 3 });
    expect((await shown()).sort()).toEqual([a, b, c, d].map((u) => u.userId).sort());
    expect(await (await reveal(eventId, owner.cookie, { action: "reset" })).json()).toEqual({ changed: 4 });
    expect(await shown()).toEqual([]);

    const named = await insertEvent(owner.userId, "named");
    await addMember(named, owner.userId, "staff");
    expect((await reveal(named, owner.cookie, { action: "all" })).status).toBe(409);
  });
});

/**
 * 投影で全員をたどれる・すぐめくれる・運営用の画面（オーナー 2026-11-29、Nostrasia 当日）。
 * 「投影が10位までしかなくて30位とかも必要だった」「目隠し解除が異常に遅い」
 */
describe("出会いランキング: 全員・すぐめくれる・運営用", () => {
  /** n 人が1件以上の出会いを持つ分布。i 人目は相手の「控え」n 人とだけ i+1 件出会うので、
   * 主役 n 人の件数は全員違う（順位が 1..n に並ぶ）。控えは件数が少なく下に並ぶ */
  async function seedMany(eventId: string, n: number) {
    const make = async () => {
      const u = await makeUser();
      await addMember(eventId, u.userId);
      return u;
    };
    const users = [];
    for (let i = 0; i < n; i++) users.push(await make());
    const spares = [];
    for (let i = 0; i < n; i++) spares.push(await make());
    const stmts = [];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j <= i; j++) {
        const [low, high] = users[i].userId < spares[j].userId ? [users[i].userId, spares[j].userId] : [spares[j].userId, users[i].userId];
        stmts.push(env.DB.prepare("INSERT INTO event_meet (id, event_id, user_low, user_high, created_at) VALUES (?, ?, ?, ?, ?)")
          .bind(crypto.randomUUID(), eventId, low, high, Date.now()));
      }
    }
    await env.DB.batch(stmts);
    return users;
  }
  const revealReq = (eventId: string, cookie: string, body: unknown) =>
    SELF.fetch(`${BASE}/api/events/${eventId}/meets/ranking/reveal`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, Origin: BASE },
      body: JSON.stringify(body),
    });

  it("投影の live は10人より多くても全員を返し、目隠しで25位も明かせる。明かした行は応答に名前入りで返る", async () => {
    const owner = await makeUser();
    const eventId = await insertEvent(owner.userId, "blind");
    await addMember(eventId, owner.userId, "staff");
    await seedMany(eventId, 30);

    const res = await SELF.fetch(liveUrl(eventId), { headers: { cookie: owner.cookie } });
    const body = (await res.json()) as MeetRankingLive;
    // 主役30人と控え30人の計60人。10位で切らずに全員が並ぶ
    expect(body.ranking.length).toBe(60);
    // 25位あたり（10位より下）の順位を1つ選ぶ。同順位がいれば一緒に明かす
    const target = body.ranking.find((r) => r.rank >= 25)!.rank;

    const r = await revealReq(eventId, owner.cookie, { action: "rank", rank: target });
    expect(r.status).toBe(200);
    const out = (await r.json()) as { changed: number; rows: { rank: number; userId: string; name: string }[] };
    expect(out.changed).toBeGreaterThan(0);
    expect(out.rows.length).toBe(out.changed);
    expect(out.rows.every((row) => row.rank === target && row.name.startsWith("表示名_"))).toBe(true);
    // 応答の行は、明かしたあとの live と同じ人
    const after = (await (await SELF.fetch(liveUrl(eventId), { headers: { cookie: owner.cookie } })).json()) as MeetRankingLive;
    const shown = after.mode === "blind" ? after.ranking.filter((x) => x.revealed).map((x) => (x.revealed ? x.userId : "")) : [];
    expect(shown.sort()).toEqual(out.rows.map((x) => x.userId).sort());
    // 隠す応答には名前を載せない
    expect(await (await revealReq(eventId, owner.cookie, { action: "hide", rank: target })).json()).toEqual({ changed: out.changed });
  });

  it("運営用の /meets/ranking は全員を名前入りで返し、合図の購読先を添える。参加者は 403", async () => {
    const owner = await makeUser();
    const eventId = await insertEvent(owner.userId, "blind");
    await addMember(eventId, owner.userId, "staff");
    const users = await seedMany(eventId, 12);
    const url = `${BASE}/api/events/${eventId}/meets/ranking`;
    expect((await SELF.fetch(url, { headers: { cookie: users[0].cookie } })).status).toBe(403);
    const body = (await (await SELF.fetch(url, { headers: { cookie: owner.cookie } })).json()) as {
      ranking: { userId: string; name: string }[];
      signal: { kind: number } | null;
    };
    expect(body.ranking.length).toBe(24);
    expect(body.ranking.every((r) => r.name.startsWith("表示名_"))).toBe(true);
    expect(body).toHaveProperty("signal");
  });
});

