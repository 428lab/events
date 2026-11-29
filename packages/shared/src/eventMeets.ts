import { z } from "zod";
import type { EventSignalSource } from "./eventSignal.js";

/**
 * 出会った記録 (#189)。イベント中に参加者どうしがQRを読み合うとお互いにXPが入る。
 *
 * 記録できるのは #330 以降、使い切りトークン付きQRの読み取り（/api/meet/scan）だけ。
 * 「相手を選んでボタンを押す」経路は廃止した。対面の裏付けが無い書き込み経路が
 * 残っていると、開催時間帯に確定メンバーの一覧から相手を選ぶだけで出会いを
 * 量産できてしまうため（XPは相手にも入る）。
 */

/** 開始30分前から「出会った」を受け付ける（開場・受付中の読み合いを想定）。
 * サーバーの記録の判定（eventMeets / meetOperations）と、イベント画面の「出会いQR」ボタンを
 * 出す時間帯が、どちらもこの値を使う */
export const MEET_WINDOW_BEFORE_MS = 30 * 60_000;
/** 終了2時間後まで受け付ける（懇親会・撤収中の読み合いを想定） */
export const MEET_WINDOW_AFTER_MS = 2 * 60 * 60_000;

/** いま出会いを記録できる時間帯か（開始30分前〜終了2時間後）。日程未確定（0）は対象外 */
export function isMeetWindowOpen(event: { startsAt: number; endsAt: number; scheduling?: boolean }, now: number): boolean {
  if (event.scheduling || event.startsAt <= 0 || event.endsAt <= 0) return false;
  return now >= event.startsAt - MEET_WINDOW_BEFORE_MS && now <= event.endsAt + MEET_WINDOW_AFTER_MS;
}

/** 出会いを記録できる共通イベント（両者が確定メンバーの開催中イベント） */
export const meetableEventSchema = z.object({
  id: z.string(),
  title: z.string(),
});
export type MeetableEvent = z.infer<typeof meetableEventSchema>;

/** 出会った人数・印を出してよい時期か (#733)。開始30分前から出し、終了後も残す。日程未確定（0）は対象外 */
export function isMeetProgressVisible(event: { startsAt: number; scheduling?: boolean }, now: number): boolean {
  if (event.scheduling || event.startsAt <= 0) return false;
  return now >= event.startsAt - MEET_WINDOW_BEFORE_MS;
}

/** 出会った人数 (#733)。分母は自分以外の確定メンバー（スタッフ・審査員を含む）。
 * 参加者一覧の件数とイベント画面上部の1行が同じ数え方をするよう、ここ1か所に置く */
export function meetProgress(
  members: readonly { status: string; userId: string }[],
  partnerIds: ReadonlySet<string>,
  selfUserId: string | undefined,
): { total: number; met: number } {
  const others = members.filter((m) => m.status === "confirmed" && m.userId !== selfUserId);
  return { total: others.length, met: others.filter((m) => partnerIds.has(m.userId)).length };
}

/** GET /api/events/:id/meets/mine のレスポンス (#733)。自分が出会った相手の ID だけ（名前・アイコンは含めない）。
 * 呼べるのはイベントを閲覧できる確定メンバーだけ */
export interface MyMeetPartners {
  userIds: string[];
}

/** ---- 読み取ったその場で確定する出会い (#330) ---- */

/** GET /api/meet/token のレスポンス。QRに載せる使い切りトークン。
 * `?current=<token>` を付けて呼ぶと、まだ読まれていなければ同じものが返る */
export interface MeetToken {
  /** `mt1.<userId>.<exp>.<nonce>.<sig>` 形式。QRの飛び先 `/m/<token>` に埋める */
  token: string;
  /** 有効期限（epoch ミリ秒）。表示側はこれを過ぎたQRを描かない */
  expiresAt: number;
  /** 渡した current が読み取り済みだったか。true ならQRを描き替える合図 */
  consumed: boolean;
  /** このQRを出し続けてよい上限（epoch ミリ秒）。過ぎたら表示側が1回だけ取り直し、
   * サーバーが次のぶんに切り替える（定期の見張りはしない。D-POLL-MIN 第5段階 5b-4） */
  displayUntil: number;
  /** 「読まれた」の合図の受け先（topic `meet-token`・本人のユーザー単位）。
   * サービス鍵が無い環境では null */
  signal?: EventSignalSource | null;
}

/** POST /api/meet/scan の入力 */
export const meetScanInput = z.object({
  token: z.string().min(10).max(512),
});
export type MeetScanInput = z.infer<typeof meetScanInput>;

/** 読み取りで1イベントぶんに起きたこと */
export interface MeetScanEventResult {
  eventId: string;
  title: string;
  /** この読み取りで新しく出会いが記録されたか（false は記録済みだった） */
  meetCreated: boolean;
  /** この読み取りで読み取った側が出席になったか（元から出席なら false） */
  attendedMe: boolean;
  /** この読み取りでQRの持ち主が出席になったか（元から出席なら false） */
  attendedTarget: boolean;
}

/** 読み取ったQRの持ち主（表示に必要な最小限） */
export interface MeetScanUser {
  id: string;
  username: string;
  name: string;
  avatarUrl: string | null;
}

/** POST /api/meet/scan のレスポンス（成功時） */
export interface MeetScanResult {
  target: MeetScanUser;
  events: MeetScanEventResult[];
  /**
   * この読み取りを取り消すための署名付きトークン (#330)。
   * 取り消せる範囲を「この読み取りが実際に書いた行」に閉じるためのもので、
   * 発行者本人・短時間しか使えない。undo にはこれ以外の入力を受け付けない。
   */
  undoToken: string;
}

/**
 * 読み取りが成立しなかった理由。利用者に何が起きたか伝えるために区別する。
 * サーバーが返すのは以下。web 側はこれに通信断・セッション切れ等を足して案内する。
 * - expired: QRの有効期限切れ（読み取り直せば成功する）
 * - used: 既に読み取られたQR（使い切りなので2回目は通らない）
 * - invalid: 壊れた・改竄されたトークン
 * - self: 自分のQRを自分で読んだ
 * - no_shared_event: 共通の参加イベントがない
 * - outside_window: 共通イベントはあるが開催時間帯の外
 * - not_confirmed_me: 共通イベントはあるが自分の参加が確定していない
 * - not_confirmed_target: 共通イベントはあるが相手の参加が確定していない
 */
export type MeetScanFailure =
  | "expired"
  | "used"
  | "invalid"
  | "self"
  | "no_shared_event"
  | "outside_window"
  | "not_confirmed_me"
  | "not_confirmed_target";

/** POST /api/meet/undo の入力。scan が返したトークンだけを受け取る */
export const meetUndoInput = z.object({
  undoToken: z.string().min(10).max(4096),
});
export type MeetUndoInput = z.infer<typeof meetUndoInput>;

/** ---- 出会いランキングの投影 (#418) ---- */

/**
 * 出会いランキングの表示設定（イベントごと）。
 * - off: 出さない。参加者向けAPIは404（イベント不存在と同一応答）で存在ごと隠す
 * - anonymous: 件数のみ（個人を特定できる値はサーバー応答に載せない）
 * - named: 名前・アバター入り（会場に大写しになる前提の設定）
 * - blind: 目隠し。順位と件数だけ出し、名前は運営が投影で1人ずつ明かす（オーナー依頼 2026-11-27）。
 *   明かしていない人の名前・userId・アバターはサーバー応答に載せない。明かすと全員に見える
 */
export const MEET_RANKING_MODES = ["off", "anonymous", "named", "blind"] as const;
export type MeetRankingMode = (typeof MEET_RANKING_MODES)[number];

/** ランキングに出す行数の上限。投影は全員をスクロールでたどれるようにする（オーナー 2026-11-29
 * 「投影が10位までしかなくて30位とかも必要だった。全部辿れるようにして欲しい」）。
 * 実質は全員だが、1つのイベントの応答が際限なく大きくならないよう上限を置く。
 * 明かす操作の順位の上限もこの値（どの順位でも明かせる） */
export const MEET_RANKING_TOP_N = 500;
/** イベント詳細の小カードに出す行（上位3位まで） */
export const MEET_RANKING_PANEL_TOP = 3;

/** ランキングの画面に出す説明（任意）の最大文字数。投影で読み切れる長さ（「上位3人に素敵なプレゼント！」など） */
export const MEET_RANKING_NOTE_MAX = 200;

/** named モードの1行。rank は競技順位（同数は同順位、次は人数分飛ぶ） */
export interface MeetRankingNamedRow {
  rank: number;
  userId: string;
  username: string;
  name: string;
  avatarUrl: string | null;
  count: number;
}

/** anonymous モードの1行。件数ごとに集約する（個人を指す値を持たない） */
export interface MeetRankingAnonymousRow {
  rank: number;
  /** 出会った人数 */
  count: number;
  /** その件数の人が何人いるか */
  people: number;
}

/** blind モードの1行。明かした人（revealed）だけ名前・アバターを持つ。
 * 明かしていない行は順位と件数だけで、誰かを指す値を一切持たない（運営にも返さない） */
export type MeetRankingBlindRow =
  | { rank: number; count: number; revealed: false }
  | ({ revealed: true } & MeetRankingNamedRow);

/** 運営の明かす操作。rank はその順位の人（同順位なら全員）を明かし、hide は戻す */
export const meetRevealInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rank"), rank: z.number().int().min(1).max(MEET_RANKING_TOP_N) }),
  /** その順位の人（同順位なら全員）を目隠しに戻す。投影でもう1回押したとき（オーナー 2026-11-27） */
  z.object({ action: z.literal("hide"), rank: z.number().int().min(1).max(MEET_RANKING_TOP_N) }),
  z.object({ action: z.literal("next") }),
  z.object({ action: z.literal("all") }),
  z.object({ action: z.literal("reset") }),
]);
export type MeetRevealInput = z.infer<typeof meetRevealInput>;

/** POST /api/events/:id/meets/ranking/reveal のレスポンス。rank で明かしたときは、明かした順位の行
 * （名前入り）を `rows` に添える。投影はこれをそのまま書き込み、合図と取り直しを待たずに名前を出す */
export interface MeetRevealResult {
  changed: number;
  rows?: MeetRankingNamedRow[];
}

/** GET /api/events/:id/meets/ranking（運営用・名前入り全員）のレスポンス。`signal` の合図で取り直す */
export interface MeetRankingStaff {
  ranking: MeetRankingNamedRow[];
  signal: EventSignalSource | null;
}

/** 呼び出した本人の順位。本人自身の値なので匿名モードでも返す */
export interface MeetRankingMe {
  rank: number;
  count: number;
}

/** GET /api/events/:id/meets/ranking/live のレスポンス。
 * mode により行の形が変わる（匿名で名前入りの行を返さないのはサーバー側の保証） */
export type MeetRankingLive = (
  | {
      mode: "named";
      ranking: MeetRankingNamedRow[];
      totalRanked: number;
      me: MeetRankingMe | null;
    }
  | {
      mode: "anonymous";
      ranking: MeetRankingAnonymousRow[];
      totalRanked: number;
      me: MeetRankingMe | null;
    }
  | {
      mode: "blind";
      ranking: MeetRankingBlindRow[];
      totalRanked: number;
      me: MeetRankingMe | null;
      /** 明かす操作ができる人（運営）か。画面の操作の出し分け用（防御はサーバー側） */
      canReveal: boolean;
    }
) & {
  /** 主催者が書いたランキングの説明（任意。空文字は出さない）。投影ページは合図で取り直すので、
   * 書き換えると開いている投影にも届く */
  note: string;
  /** Where the ranking screen hears "meets changed, refetch" (topic `meet-ranking`,
   * D-POLL-MIN Phase 5b). Null without a service key */
  signal?: EventSignalSource | null;
};

/** 目隠しモードの応答か（union と note の交差で絞り込みが効かないため、型ガードを1つ置く） */
export type MeetRankingBlindLive = Extract<MeetRankingLive, { mode: "blind" }>;
export function isBlindRanking(data: MeetRankingLive | undefined | null): data is MeetRankingBlindLive {
  return data?.mode === "blind";
}
