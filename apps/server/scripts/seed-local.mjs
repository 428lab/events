#!/usr/bin/env node
/**
 * ローカル D1 にテストデータを入れる (#739)。**ローカル専用**で、本番・staging には実行できない。
 *
 *   node apps/server/scripts/seed-local.mjs [--phase live|before|ended]
 *
 * 作るもの（何度実行しても同じ状態に作り直す。seed 以外の行には触らない）
 * - 公開イベント「出会い確認イベント」（id: seed-meet-event、出席チェック ON）
 * - dev-login のユーザー（開発ユーザー）を運営として確定・来場済みにする
 * - 確定参加者 11 人。そのうち 5 人と出会い済み、7 人が来場済み
 * - ほかに順番待ち 1 人、キャンセル 1 人（一覧の「まだ」に出ないことを確かめる用）
 *
 * --phase で時刻を選ぶ（出会いを記録できるのは、開始 30 分前〜終了 2 時間後）
 * - live（既定）: 1 時間前に開始し、3 時間後に終了。記録できる時間帯
 * - before: 2 時間後に開始。記録できる時間帯の前
 * - ended: 8 時間前に開始し、5 時間前に終了。記録できる時間帯の後
 *
 * 守っていること
 * - wrangler には常に `--local` を付ける。`--remote` / `--env` などの引数は受け付けない
 * - 127.0.0.1:8787 で dev が動いていたら中止する（dev の実行中に d1 execute すると state が壊れる）
 * - 実行後に .wrangler/state/v3/x/x/metadata.sqlite* を消す。消さないと次の dev 起動が `_cf_ALARM` で落ちる
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const EVENT_ID = "seed-meet-event";

function fail(message) {
  console.error(`seed-local: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  let phase = "live";
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--phase") phase = argv[++i];
    else if (a.startsWith("--phase=")) phase = a.slice("--phase=".length);
    else fail(`知らない引数です: ${a}（使えるのは --phase live|before|ended だけ。ローカル専用です）`);
  }
  if (!["live", "before", "ended"].includes(phase)) fail(`--phase は live / before / ended のどれかです: ${phase}`);
  return { phase };
}

function devServerRunning() {
  return new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port: 8787 });
    socket.setTimeout(1000);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", () => resolve(false));
  });
}

function times(phase, now) {
  const h = 60 * 60 * 1000;
  if (phase === "before") return { startsAt: now + 2 * h, endsAt: now + 5 * h };
  if (phase === "ended") return { startsAt: now - 8 * h, endsAt: now - 5 * h };
  return { startsAt: now - 1 * h, endsAt: now + 3 * h };
}

const q = (s) => `'${String(s).replaceAll("'", "''")}'`;

function buildSql(phase, now) {
  const { startsAt, endsAt } = times(phase, now);
  const DEV = "(SELECT id FROM user WHERE discord_id = 'dev-user')";
  // name, status, met, attended
  const people = [
    ["Aoi", "confirmed", 1, 1],
    ["kenta", "confirmed", 1, 1],
    ["みさき", "confirmed", 0, 1],
    ["tomo", "confirmed", 1, 1],
    ["Ryo", "confirmed", 0, 1],
    ["はるか", "confirmed", 0, 0],
    ["yuu", "confirmed", 1, 1],
    ["さくら", "confirmed", 0, 1],
    ["Daichi", "confirmed", 0, 0],
    ["nana", "confirmed", 1, 0],
    ["shun", "confirmed", 0, 0],
    ["順番待ちさん", "waitlist", 0, 0],
    ["キャンセルさん", "canceled", 0, 0],
  ];
  const lines = [
    // dev-login と同じユーザー（discord_id = dev-user）。既にあればそれを使う
    `INSERT OR IGNORE INTO user (id, discord_id, username, global_name, avatar_url, created_at, card_image_generation)
     VALUES ('seed-dev-user', 'dev-user', 'DevUser', '開発ユーザー', NULL, ${now}, lower(hex(randomblob(16))));`,
    `DELETE FROM event_meet WHERE event_id = ${q(EVENT_ID)};`,
    `DELETE FROM event_member WHERE event_id = ${q(EVENT_ID)};`,
    `DELETE FROM event WHERE id = ${q(EVENT_ID)};`,
    `INSERT INTO event (id, title, starts_at, ends_at, venue_type, venue_offline, created_by, created_at, status, visibility, attendance_check)
     VALUES (${q(EVENT_ID)}, '出会い確認イベント', ${startsAt}, ${endsAt}, 'offline', '会場', ${DEV}, ${now}, 'published', 'public', 1);`,
    `INSERT INTO event_member (id, event_id, user_id, role, slot_id, status, created_at, attended, attended_at)
     VALUES ('seed-member-dev', ${q(EVENT_ID)}, ${DEV}, 'staff', NULL, 'confirmed', ${now}, 1, ${now});`,
  ];
  people.forEach(([name, status, met, attended], i) => {
    const n = i + 1;
    const uid = `seed-user-${n}`;
    lines.push(
      `INSERT OR IGNORE INTO user (id, discord_id, username, global_name, avatar_url, created_at, card_image_generation)
       VALUES (${q(uid)}, ${q(`seed-local-${n}`)}, ${q(`seedlocal${n}`)}, ${q(name)}, NULL, ${now}, ${q(`seedlocal${n}`)});`,
      `INSERT INTO event_member (id, event_id, user_id, role, slot_id, status, created_at, attended, attended_at)
       VALUES (${q(`seed-member-${n}`)}, ${q(EVENT_ID)}, ${q(uid)}, 'participant', NULL, ${q(status)}, ${now + n}, ${attended}, ${attended ? now : "NULL"});`,
    );
    if (met) {
      // ペアは (user_low, user_high) の順で持つ
      lines.push(
        `INSERT INTO event_meet (id, event_id, user_low, user_high, created_at)
         VALUES (${q(`seed-meet-${n}`)}, ${q(EVENT_ID)}, min(${DEV}, ${q(uid)}), max(${DEV}, ${q(uid)}), ${now});`,
      );
    }
  });
  return lines.join("\n");
}

function clearMiniflareMetadata() {
  const state = path.join(repoRoot, ".wrangler/state/v3");
  if (!existsSync(state)) return;
  for (const kind of readdirSync(state)) {
    const kindDir = path.join(state, kind);
    for (const obj of safeList(kindDir)) {
      for (const f of safeList(path.join(kindDir, obj))) {
        if (f.startsWith("metadata.sqlite")) rmSync(path.join(kindDir, obj, f), { force: true });
      }
    }
  }
}

function safeList(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

const { phase } = parseArgs(process.argv.slice(2));
if (await devServerRunning()) {
  fail("127.0.0.1:8787 で dev サーバが動いています。止めてから実行してください（dev の実行中に d1 execute すると state が壊れます）");
}
const dir = mkdtempSync(path.join(tmpdir(), "events-seed-"));
const file = path.join(dir, "seed.sql");
writeFileSync(file, buildSql(phase, Date.now()));
// 引数は固定。--local 以外のターゲットには向けない
const res = spawnSync("npx", ["wrangler", "d1", "execute", "eventer", "--local", "--file", file], {
  cwd: repoRoot,
  stdio: ["ignore", "inherit", "inherit"],
});
rmSync(dir, { recursive: true, force: true });
clearMiniflareMetadata();
if (res.status !== 0) fail(`wrangler d1 execute が失敗しました（exit ${res.status}）`);
console.log(`\nseed-local: 完了（phase=${phase}）。dev を起動して /events/${EVENT_ID} を開いてください（ログインは POST /api/auth/dev-login）`);
