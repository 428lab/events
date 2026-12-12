import { env } from "../runtime.js";
import { consumeNonce, isNonceUsed, releaseNonce } from "./usedNonce.js";

/**
 * 出会い確定QRのトークン (#330)。
 * `mt1.<userId>.<exp>.<nonce>.<sig>` 形式の署名付き・使い切りトークン。
 *
 * 以前のQRは公開プロフィールのURLだったので、URLを知っているだけで誰でも開けた。
 * 対面していない相手が出会い（と受付代わりの出席）を成立させられないよう、
 * **1つのトークンは1回しか使えない**ようにする。画面の写真を後から渡されても、
 * 目の前の人が読んだ時点で使用済みになっているので成立しない。
 *
 * 使い切りにしたぶん有効期限は緩めてよい。その場で新規登録する人が
 * OAuth の往復を終える前に切れると、正常なQRを読み直させることになるため。
 *
 * 署名は lib/checkinToken.ts と同じ流儀（SESSION_SECRET の HMAC-SHA256、
 * 用途プレフィックスでドメイン分離）。
 */

/**
 * トークンの有効期間（秒）。
 *
 * 使い切りが効くので短くする必要がない。10分にしたのは:
 * - その場で新規登録する人の OAuth 往復（サインアップ込み）に間に合わせる
 * - 使用済み記録を捨てる基準が要る（後述の共有テーブルの掃除に合わせる）
 * - 誰にも読まれなかったQRが生き続けるのを防ぐ
 * なお出会いの記録には開催時間帯（前30分〜後2時間）の条件が別途あるので、
 * イベントが終われば有効期限内でも使えない。
 *
 * 変更したら lib/usedNonce.ts の SHARED_TTLS_MS も直すこと（使用済み記録の
 * 掃除しきい値がそこで全用途の最長 TTL から決まっている）。
 */
export const MEET_TOKEN_TTL_SEC = 10 * 60;

/**
 * 1枚のQRを出し続ける上限（秒）。
 *
 * 使い切りなので有効期限は10分あるが、読まれないかぎり同じQRが出続けると、
 * その画面を撮った写真が10分間使えることになる（不在の人に先に消費されると
 * 目の前の人が読めない）。読み取りが終わらないうちに切り替わらない長さは
 * 残しつつ、写真が効く窓を1分台に抑える。 */
export const MEET_TOKEN_MAX_DISPLAY_SEC = 90;

/** そのトークンを出し始めてから MEET_TOKEN_MAX_DISPLAY_SEC を過ぎたか。
 * 発行時刻はトークン自身の exp から逆算できるので、保存は増やさない */
export function meetTokenTooOld(exp: number, now = Date.now()): boolean {
  const issuedAtSec = exp - MEET_TOKEN_TTL_SEC;
  return now / 1000 - issuedAtSec > MEET_TOKEN_MAX_DISPLAY_SEC;
}

/** そのトークンを出し続けてよい上限（epoch ミリ秒）。meetTokenTooOld が true に
 * 変わる時刻に揃える。表示側はこの時刻に1回だけ取り直す（D-POLL-MIN 第5段階 5b-4） */
export function meetTokenDisplayUntil(exp: number): number {
  return (exp - MEET_TOKEN_TTL_SEC + MEET_TOKEN_MAX_DISPLAY_SEC) * 1000;
}

/** 読み取り済みの記録につける接頭辞。共有テーブルで他用途の nonce と
 * ぶつからないようにする（衝突すると片方が「使用済み」に見えてしまう） */
const USED_NONCE_PREFIX = "meet:";

/** 「画面から降ろした」印。読み取り済み（`meet:`）とは別のキーにする。
 *
 * 同じキーにすると、読み直し（確保→何も書かない→解放）の最中に描き替えが
 * 走ったとき、描き替えが付けた印を解放が消してしまい、**画面から降ろした
 * はずのトークンが有効期限まで生き返る**（誰も表示していないので、その後
 * 消費されることもない）。解放が触るのは `meet:` 側だけにして分離する。 */
const RETIRED_NONCE_PREFIX = "meetret:";

/**
 * 取り消しトークンの有効期間（秒）。
 * 「読み取った直後に気づいて戻す」ための猶予で、10分あれば足りる。
 * 長く持たせるほど、後から出席や出会いを剥がせる時間が伸びるだけなので短くする。
 * これを過ぎたぶんの訂正は、運営画面の出席チェックで行う。 */
export const MEET_UNDO_TTL_SEC = 10 * 60;

/** 署名の長さ（hex 文字数）。HMAC-SHA256 の先頭16バイト=128ビットに切り詰める。
 * QRは対面で少し離れた位置から読むので、モジュール数を増やさないことが
 * 読み取り成功率に効く。128ビットあれば総当たりでの推測は成立しない */
const SIG_HEX_LEN = 32;

async function hmacHex(message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.sessionSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(message),
  );
  return [...new Uint8Array(sig)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, SIG_HEX_LEN);
}

/** タイミング攻撃を避ける定数時間比較（hex 文字列想定） */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * QR に載せる詰めた形 `M2<base32>`（オーナー 2026-12-10「出会いのQRを読みやすく」）。
 *
 * 中身は mt1 と**同じトークン**（同じ userId・exp・nonce・同じ署名）を、バイト列にして
 * base32（RFC 4648 の大文字と 2–7）で書いただけ。署名の入力（`meet:<userId>:<exp>:<nonce>`）も
 * 切り詰め方（HMAC-SHA256 の先頭16バイト＝128ビット）も変えないので、確かさは mt1 と同じ:
 * 使い切り（nonce）・10分で切れる（exp）・署名は SESSION_SECRET の HMAC。
 *
 * 大文字と数字だけにするのは、QR の英数字モード（1文字5.5ビット）に乗せるため。base64url は
 * 小文字と記号を含んでバイトモード（1文字8ビット）になり、文字数は短くても QR は細かくなる。
 * 実測（events.kojira.io、誤り訂正 M）: mt1 はバージョン7（45マス角）、M2 はバージョン5（37マス角）。
 *
 * 並び: userId（UUID 16バイト）・exp（秒、4バイト big-endian）・nonce（8バイト）・署名（16バイト）
 * ＝44バイト → base32 で71文字。userId が UUID でないときは詰められないので mt1 のまま出す。
 */
const COMPACT_PREFIX = "M2";
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const COMPACT_BYTES = 16 + 4 + 8 + SIG_HEX_LEN / 2;

const hexToBytes = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
const bytesToHex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

function base32Encode(bytes: Uint8Array): string {
  let out = "", bits = 0, value = 0;
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

/** 読めない文字・長さ違いは null。小文字で来ても読む（読み取りアプリが小文字にすることがある） */
function base32Decode(text: string, length: number): Uint8Array | null {
  const out = new Uint8Array(length);
  let bits = 0, value = 0, i = 0;
  for (const ch of text.toUpperCase()) {
    const v = B32.indexOf(ch);
    if (v < 0) return null;
    value = ((value << 5) | v) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      if (i >= length) return null;
      out[i++] = (value >>> (bits - 8)) & 0xff;
      bits -= 8;
    }
  }
  return i === length ? out : null;
}

function toCompact(userId: string, exp: number, nonce: string, sig: string): string | null {
  if (!UUID_RE.test(userId) || !/^[0-9a-f]{16}$/.test(nonce) || sig.length !== SIG_HEX_LEN) return null;
  const bytes = new Uint8Array(COMPACT_BYTES);
  bytes.set(hexToBytes(userId.replace(/-/g, "")), 0);
  new DataView(bytes.buffer).setUint32(16, exp);
  bytes.set(hexToBytes(nonce), 20);
  bytes.set(hexToBytes(sig), 28);
  return COMPACT_PREFIX + base32Encode(bytes);
}

/** M2 を mt1 と同じ部品に戻す。形が違えば null（署名はここでは見ない） */
function fromCompact(token: string): { userId: string; exp: number; nonce: string; sig: string } | null {
  if (token.slice(0, 2).toUpperCase() !== COMPACT_PREFIX) return null;
  const bytes = base32Decode(token.slice(2), COMPACT_BYTES);
  if (!bytes) return null;
  const u = bytesToHex(bytes.subarray(0, 16));
  return {
    userId: `${u.slice(0, 8)}-${u.slice(8, 12)}-${u.slice(12, 16)}-${u.slice(16, 20)}-${u.slice(20)}`,
    exp: new DataView(bytes.buffer).getUint32(16),
    nonce: bytesToHex(bytes.subarray(20, 28)),
    sig: bytesToHex(bytes.subarray(28)),
  };
}

export async function createMeetToken(
  userId: string,
  now = Date.now(),
): Promise<{ token: string; expiresAt: number }> {
  const exp = Math.floor(now / 1000) + MEET_TOKEN_TTL_SEC;
  // nonce は使用済み記録の鍵。推測不能である必要はない（署名が別にある）が、
  // 同時に出回るトークン同士でぶつからない程度の幅は要る
  const nonce = [...crypto.getRandomValues(new Uint8Array(8))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const sig = await hmacHex(`meet:${userId}:${exp}:${nonce}`);
  // QR を粗くするため詰めた形で出す。詰められない userId のときだけ従来の形
  const token = toCompact(userId, exp, nonce, sig) ?? `mt1.${userId}.${exp}.${nonce}.${sig}`;
  return { token, expiresAt: exp * 1000 };
}

export type MeetTokenVerifyResult =
  | { ok: true; userId: string; exp: number; nonce: string }
  | { ok: false; reason: "invalid" | "expired" };

/** 署名と有効期限だけを検証する（使用済みかは見ない）。
 * 「自分自身のQR」等を消費前に弾けるよう、consume とは分けている。
 * 詰めた形（M2）と従来の形（mt1。出したままの画面・共有済みのリンク）の両方を受ける */
export async function verifyMeetToken(
  token: string,
  now = Date.now(),
): Promise<MeetTokenVerifyResult> {
  let userId: string, exp: number, nonce: string, sig: string;
  const compact = fromCompact(token);
  if (compact) {
    ({ userId, exp, nonce, sig } = compact);
  } else {
    // userId は UUID（"." を含まない）なので "." split で安全に分解できる
    const parts = token.split(".");
    if (parts.length !== 5 || parts[0] !== "mt1") {
      return { ok: false, reason: "invalid" };
    }
    const [, u, expStr, n, s] = parts;
    userId = u!;
    exp = Number(expStr);
    nonce = n!;
    sig = s!;
  }
  if (!userId || !Number.isInteger(exp) || !nonce || !sig) {
    return { ok: false, reason: "invalid" };
  }
  const expected = await hmacHex(`meet:${userId}:${exp}:${nonce}`);
  if (!timingSafeEqual(sig, expected)) return { ok: false, reason: "invalid" };
  if (exp * 1000 < now) return { ok: false, reason: "expired" };
  return { ok: true, userId, exp, nonce };
}

/** トークンを読み取り用に確保する。既に使われていれば false（＝2回目以降）。
 * 画面から降ろされたトークンもここで弾く。記録先と掃除は lib/usedNonce.ts */
export async function consumeMeetToken(nonce: string): Promise<boolean> {
  if (await isNonceUsed(RETIRED_NONCE_PREFIX + nonce)) return false;
  return consumeNonce(USED_NONCE_PREFIX + nonce);
}

/** 確保したトークンを手放す。読み取りが何も記録しなかったときに使う。
 * 確保できた（consumeMeetToken が true を返した）本人だけが呼ぶこと */
export async function releaseMeetToken(nonce: string): Promise<void> {
  await releaseNonce(USED_NONCE_PREFIX + nonce);
}

/** そのトークンをもう使えなくする（画面から降ろすとき）。
 * 読み取りの確保とは別キーなので、読み直しの解放では消えない */
export async function retireMeetToken(nonce: string): Promise<void> {
  await consumeNonce(RETIRED_NONCE_PREFIX + nonce);
}

/** そのトークンが実際に読み取られたか。表示の文言（読み取られました）に使う */
export async function isMeetTokenRead(nonce: string): Promise<boolean> {
  return isNonceUsed(USED_NONCE_PREFIX + nonce);
}

/** そのトークンがもう使えないか（読み取り済み、または画面から降ろした）。
 * 記録は消さないので、何度呼んでも結果は変わらない */
export async function isMeetTokenUsed(nonce: string): Promise<boolean> {
  return (
    (await isNonceUsed(USED_NONCE_PREFIX + nonce)) ||
    (await isNonceUsed(RETIRED_NONCE_PREFIX + nonce))
  );
}
/**
 * 取り消しトークン (#330)。
 *
 * 「その読み取りが実際に書いた行」だけを取り消せるようにするための封筒。
 * 取り消し対象をクライアントの自己申告（相手のID・イベントID）で受けると、
 * 確定メンバーなら誰でも「相手が記録した出会い」や「受付で正規に付いた出席」を
 * 剥がせてしまう。そこで scan 側が書いた内容そのものを署名して持たせ、
 * undo はこのトークン以外を受け付けない。
 *
 * ペイロードは JSON を base64url にしただけで秘匿性はない（読めても、
 * 署名できないので改竄はできない）。
 */
export interface MeetUndoPayload {
  /** 読み取った側（このトークンを使えるのはこの人だけ） */
  scannerId: string;
  /** QRの持ち主 */
  targetId: string;
  /** この読み取りが実際に書いたぶん。書いていないイベントは入らない */
  grants: {
    eventId: string;
    /** この読み取りで出会いを作った */
    meetCreated: boolean;
    /** この読み取りで読み取った側を出席にした */
    attendedMe: boolean;
    /** この読み取りで持ち主を出席にした */
    attendedTarget: boolean;
  }[];
  /** 有効期限（epoch 秒） */
  exp: number;
}

function base64UrlEncode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(s: string): string | null {
  try {
    const padded = s.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export async function createUndoToken(
  payload: Omit<MeetUndoPayload, "exp">,
  now = Date.now(),
): Promise<string> {
  const body: MeetUndoPayload = {
    ...payload,
    exp: Math.floor(now / 1000) + MEET_UNDO_TTL_SEC,
  };
  const encoded = base64UrlEncode(JSON.stringify(body));
  // 用途プレフィックスでQRのトークンとドメイン分離する（同じ鍵の使い回しを防ぐ）
  const sig = await hmacHex(`meet-undo:${encoded}`);
  return `mu1.${encoded}.${sig}`;
}

export type MeetUndoVerifyResult =
  | { ok: true; payload: MeetUndoPayload }
  | { ok: false; reason: "invalid" | "expired" };

export async function verifyUndoToken(
  token: string,
  now = Date.now(),
): Promise<MeetUndoVerifyResult> {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "mu1") {
    return { ok: false, reason: "invalid" };
  }
  const [, encoded, sig] = parts;
  const expected = await hmacHex(`meet-undo:${encoded}`);
  if (!timingSafeEqual(sig, expected)) return { ok: false, reason: "invalid" };
  const json = base64UrlDecode(encoded);
  if (!json) return { ok: false, reason: "invalid" };
  let payload: MeetUndoPayload;
  try {
    payload = JSON.parse(json) as MeetUndoPayload;
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (
    typeof payload?.scannerId !== "string" ||
    typeof payload?.targetId !== "string" ||
    !Array.isArray(payload?.grants) ||
    !Number.isInteger(payload?.exp)
  ) {
    return { ok: false, reason: "invalid" };
  }
  if (payload.exp * 1000 < now) return { ok: false, reason: "expired" };
  return { ok: true, payload };
}
