import { SELF, env } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import type { AppOperatorsPayload } from "@eventer/shared";

/**
 * アプリの運用者（管理者）を管理画面から増やす（docs/app-operators.md）。
 * 設定の管理者は ADMIN_DISCORD_IDS(=dev-user)。追加した運用者は Discord 以外のログインでもよい。
 */
const BASE = "https://example.com";

async function makeUser(opts: { config?: boolean } = {}) {
  const uid = crypto.randomUUID(), sid = crypto.randomUUID();
  const username = `op_${uid.slice(0, 8)}`;
  await env.DB.prepare(
    "INSERT INTO user (id, discord_id, username, global_name, avatar_url, created_at) VALUES (?, ?, ?, ?, NULL, ?)",
  ).bind(uid, opts.config ? "dev-user" : `nostr:${uid}`, username, "テスト", Date.now()).run();
  await env.DB.prepare("INSERT INTO session (id, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(sid, uid, Date.now() + 86400000).run();
  return { userId: uid, username, cookie: `eventer_session=${sid}` };
}

/** 設定の管理者（dev-user）。テストごとに記憶域が分かれるので、毎回あれば使い、無ければ作る */
async function config() {
  const row = await env.DB.prepare("SELECT id, username FROM user WHERE discord_id = 'dev-user'").first<{ id: string; username: string }>();
  if (!row) return makeUser({ config: true });
  const sid = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO session (id, user_id, expires_at) VALUES (?, ?, ?)").bind(sid, row.id, Date.now() + 86400000).run();
  return { userId: row.id, username: row.username, cookie: `eventer_session=${sid}` };
}

const list = (cookie: string) => SELF.fetch(`${BASE}/api/admin/operators`, { headers: { cookie } });
const add = (cookie: string, username: string, origin = BASE) =>
  SELF.fetch(`${BASE}/api/admin/operators`, {
    method: "POST",
    headers: { cookie, origin, "content-type": "application/json" },
    body: JSON.stringify({ username }),
  });
const remove = (cookie: string, userId: string) =>
  SELF.fetch(`${BASE}/api/admin/operators/${userId}`, { method: "DELETE", headers: { cookie, origin: BASE } });
const isAdminMe = async (cookie: string) =>
  ((await (await SELF.fetch(`${BASE}/api/auth/me`, { headers: { cookie } })).json()) as { isAdmin: boolean }).isAdmin;

/** 他人の下書きのイベント（見られるのは運営・管理者だけ。eventManagerSql の SQL 側の門） */
async function draftEventOf(ownerId: string) {
  const id = crypto.randomUUID(), now = Date.now();
  await env.DB.prepare(
    `INSERT INTO event (id, title, starts_at, ends_at, venue_type, status, created_by, created_at)
     VALUES (?, '下書き', ?, ?, 'offline', 'draft', ?, ?)`,
  ).bind(id, now + 86400000, now + 90000000, ownerId, now).run();
  await env.DB.prepare(
    "INSERT INTO event_member (id, event_id, user_id, role, slot_id, status, created_at) VALUES (?, ?, ?, 'staff', NULL, 'confirmed', ?)",
  ).bind(crypto.randomUUID(), id, ownerId, now).run();
  return id;
}
const getEvent = (cookie: string, id: string) => SELF.fetch(`${BASE}/api/events/${id}`, { headers: { cookie } });

async function cleanupOperators() {
  await env.DB.prepare("DELETE FROM app_operator").run();
}

describe("アプリの運用者", () => {
  it("追加した運用者（Discord 以外）は管理者になり、外すと戻る。画面の判定（JS）と SQL の判定の両方", async () => {
    await cleanupOperators();
    const admin = await config();
    const owner = await makeUser();
    const op = await makeUser();
    const eventId = await draftEventOf(owner.userId);

    // 追加前: 管理画面も、他人の下書きも見られない
    expect((await list(op.cookie)).status).toBe(403);
    expect(await isAdminMe(op.cookie)).toBe(false);
    expect((await getEvent(op.cookie, eventId)).status).toBe(404);

    const res = await add(admin.cookie, `@${op.username}`);
    expect(res.status).toBe(201);
    const body = (await res.json()) as AppOperatorsPayload;
    const added = body.operators.find((o) => o.user.id === op.userId);
    expect(added?.source).toBe("added");
    expect(added?.addedBy?.id).toBe(admin.userId);
    expect(body.operators.find((o) => o.user.id === admin.userId)?.source).toBe("config");

    expect((await list(op.cookie)).status).toBe(200);
    expect(await isAdminMe(op.cookie)).toBe(true);
    expect((await getEvent(op.cookie, eventId)).status).toBe(200);

    // 監査ログ
    const audit = await env.DB.prepare(
      "SELECT action, actor_user_id, target_user_id FROM audit_log WHERE action IN ('app_operator_add','app_operator_remove') AND target_user_id = ? ORDER BY created_at",
    ).bind(op.userId).all<{ action: string; actor_user_id: string }>();
    expect(audit.results.map((r) => r.action)).toEqual(["app_operator_add"]);

    expect((await remove(admin.cookie, op.userId)).status).toBe(200);
    expect(await isAdminMe(op.cookie)).toBe(false);
    expect((await getEvent(op.cookie, eventId)).status).toBe(404);
    expect((await list(op.cookie)).status).toBe(403);
    const audit2 = await env.DB.prepare(
      "SELECT action FROM audit_log WHERE action = 'app_operator_remove' AND target_user_id = ?",
    ).bind(op.userId).all();
    expect(audit2.results).toHaveLength(1);
  });

  it("管理者でない人は一覧も追加も削除もできない。別のオリジンからの追加も弾く", async () => {
    await cleanupOperators();
    const admin = await config();
    const user = await makeUser();
    const other = await makeUser();
    expect((await list(user.cookie)).status).toBe(403);
    expect((await add(user.cookie, user.username)).status).toBe(403);
    expect((await add(user.cookie, other.username)).status).toBe(403);
    expect((await remove(user.cookie, admin.userId)).status).toBe(403);
    expect((await add(admin.cookie, other.username, "https://evil.example")).status).toBe(403);
    expect(await env.DB.prepare("SELECT COUNT(*) n FROM app_operator").first<{ n: number }>()).toEqual({ n: 0 });
  });

  it("退会申請中の運用者は管理者ではなく、追加もできない", async () => {
    await cleanupOperators();
    const admin = await config();
    const op = await makeUser();
    const owner = await makeUser();
    const eventId = await draftEventOf(owner.userId);
    expect((await add(admin.cookie, op.username)).status).toBe(201);
    await env.DB.prepare("UPDATE user SET deleted_at = ? WHERE id = ?").bind(Date.now(), op.userId).run();
    // セッションでは無効（currentUser が null）。SQL の門も在籍中だけ
    expect((await getEvent(op.cookie, eventId)).status).toBe(404);
    const operators = ((await (await list(admin.cookie)).json()) as AppOperatorsPayload).operators;
    expect(operators.some((o) => o.user.id === op.userId)).toBe(false);
    const pending = await makeUser();
    await env.DB.prepare("UPDATE user SET deleted_at = ? WHERE id = ?").bind(Date.now(), pending.userId).run();
    expect((await add(admin.cookie, pending.username)).status).toBe(404);
  });

  it("設定の管理者は画面から外せない。最後の管理者は外せない。二重の追加は 409", async () => {
    await cleanupOperators();
    const admin = await config();
    expect((await remove(admin.cookie, admin.userId)).status).toBe(400);
    expect((await add(admin.cookie, admin.username)).status).toBe(409);

    const op = await makeUser();
    expect((await add(admin.cookie, op.username)).status).toBe(201);
    expect((await add(admin.cookie, op.username)).status).toBe(409);

    // 設定の管理者がいなくなった（退会申請中）と仮定すると、残る運用者は最後の1人で外せない
    await env.DB.prepare("UPDATE user SET deleted_at = ? WHERE id = ?").bind(Date.now(), admin.userId).run();
    try {
      expect((await remove(op.cookie, op.userId)).status).toBe(409);
      expect(await isAdminMe(op.cookie)).toBe(true);
    } finally {
      await env.DB.prepare("UPDATE user SET deleted_at = NULL WHERE id = ?").bind(admin.userId).run();
    }
    // 管理者がほかにいれば、自分で外れられる
    expect((await remove(op.cookie, op.userId)).status).toBe(200);
  });

  it("追加の候補: 管理者だけが引ける。名前・ハンドルの部分一致、退会申請中は出ない、運用者には印。% は文字として扱う", async () => {
    const admin = await config();
    const plain = await makeUser();
    const target = await makeUser();
    await env.DB.prepare("UPDATE user SET global_name = ? WHERE id = ?").bind("候補ターゲット", target.userId).run();
    const gone = await makeUser();
    await env.DB.prepare("UPDATE user SET global_name = ?, deleted_at = ? WHERE id = ?").bind("候補ターゲット退会", Date.now(), gone.userId).run();
    const search = (cookie: string, q: string) => SELF.fetch(`${BASE}/api/admin/operators/candidates?q=${encodeURIComponent(q)}`, { headers: { cookie } });

    expect((await search(plain.cookie, "候補")).status).toBe(403);
    const body = (await (await search(admin.cookie, "候補ターゲ")).json()) as { candidates: { id: string; isAdmin: boolean; avatarUrl: string | null }[] };
    expect(body.candidates.map((c) => c.id)).toEqual([target.userId]);
    expect(body.candidates[0]!.isAdmin).toBe(false);
    const byHandle = (await (await search(admin.cookie, `@${target.username.slice(0, 6)}`)).json()) as { candidates: { id: string }[] };
    expect(byHandle.candidates.map((c) => c.id)).toContain(target.userId);
    const self = (await (await search(admin.cookie, admin.username)).json()) as { candidates: { id: string; isAdmin: boolean }[] };
    expect(self.candidates.find((c) => c.id === admin.userId)?.isAdmin).toBe(true);
    // % はワイルドカードとして効かない
    expect(((await (await search(admin.cookie, "%")).json()) as { candidates: unknown[] }).candidates).toEqual([]);
    await cleanupOperators();
  });
});

