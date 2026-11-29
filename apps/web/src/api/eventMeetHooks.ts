import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { MeetRankingBlindRow, MeetRankingLive, MeetRankingStaff, MeetRevealInput, MeetRevealResult, MeetScanResult, MeetToken, MyMeetPartners } from "@eventer/shared";
import { api } from "./client.js";
import { PARTICIPANT_SIGNAL_JITTER_MS, useEventSignal } from "../lib/signalHub.js";

/** 会場の電波が悪いときに待ち続けないための上限（ミリ秒）。
 * これを過ぎたら打ち切って、画面から再試行できるようにする */
const MEET_REQUEST_TIMEOUT_MS = 15_000;

/** 表示の上限（displayUntil）を過ぎてから取り直すまでの余裕（ミリ秒）。
 * サーバーの「出しすぎ」判定が確実に立ってから聞く */
const MEET_TOKEN_CAP_GRACE_MS = 500;

/** 自分のQRに載せる使い切りトークン (#330)。
 *
 * 表示中のトークンを `current` に添えて問い合わせ、まだ読まれていなければ
 * 同じものが返る（QRは変わらない）。読まれた・切れたときだけ次のぶんが返る。
 *
 * 定期の見張りはしない（D-POLL-MIN 第5段階 5b-4）。取り直すのは次の2つだけ:
 * - 読まれたとき: /scan が本人宛てに出す合図（topic `meet-token`）。待たせない（jitter 0）
 * - 表示の上限（displayUntil）: その時刻に1回だけ。サーバーが次のぶんに切り替える
 *
 * 合図はリレーの WebSocket で届くので、ブラウザが報告する可視状態に左右されない
 * (#420: スマホでは表示中でも visibilityState が hidden のまま残ることがある)。
 * 合図を取りこぼすと、QRは上限まで使用済みのまま残る（読んだ側には「使用済み」が出る）。 */
export function useMyMeetToken(enabled: boolean, current: string | null) {
  const query = useQuery({
    // current はキーに入れない。入れるとトークンが変わるたびに
    // 別クエリになり、前のデータが残ったまま画面がちらつく
    queryKey: ["meet-token"],
    enabled,
    queryFn: () =>
      api.get<MeetToken>(
        current
          ? `/meet/token?current=${encodeURIComponent(current)}`
          : "/meet/token",
        { timeoutMs: MEET_REQUEST_TIMEOUT_MS },
      ),
    refetchOnWindowFocus: true,
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });
  const { refetch } = query;
  const qc = useQueryClient();
  // 読まれた＝自分の出会いが増えたので、参加者一覧の「出会った」(#733) も取り直す
  useEventSignal(enabled ? query.data?.signal : null, () => {
    invalidateMyMeetPartners(qc);
    return refetch();
  });
  // 表示の上限で1回だけ取り直す（時刻はデータが決める。周期のタイマーではない）
  const displayUntil = enabled ? query.data?.displayUntil : undefined;
  useEffect(() => {
    if (displayUntil === undefined) return;
    const timer = setTimeout(() => void refetch(), Math.max(0, displayUntil - Date.now()) + MEET_TOKEN_CAP_GRACE_MS);
    return () => clearTimeout(timer);
  }, [displayUntil, refetch]);
  return query;
}

/** 自分が出会った相手の ID (#733)。参加者一覧の「出会った」の印・件数・絞り込みに使う。
 * enabled は「確定メンバー && 開始30分前以降」（それ以外はサーバーが 404 を返す）。
 * 定期の取り直しはしない。読み取り・取り消し・自分のQRが読まれた合図で取り直す */
export function useMyMeetPartners(eventId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["event", eventId, "meets-mine"],
    enabled: Boolean(eventId) && enabled,
    queryFn: () => api.get<MyMeetPartners>(`/events/${eventId}/meets/mine`),
    retry: false,
  });
}

/** どのイベントの出会いが動いたか分からない経路（取り消し・読まれた合図）でも拾えるよう、全イベントぶんを取り直す */
function invalidateMyMeetPartners(qc: QueryClient) {
  return qc.invalidateQueries({
    predicate: (q) => q.queryKey[0] === "event" && q.queryKey[2] === "meets-mine",
  });
}

/** QRを読み取ったその場での出会い記録 (#330) */
export function useMeetScan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (token: string) =>
      api.post<MeetScanResult>(
        "/meet/scan",
        { token },
        { timeoutMs: MEET_REQUEST_TIMEOUT_MS },
      ),
    onSuccess: () => invalidateMyMeetPartners(qc),
  });
}

/** 読み取りの取り消し (#330)。scan が返したトークンだけを渡す */
export function useMeetUndo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (undoToken: string) =>
      api.post<{ undone: number; attendanceRevoked: boolean }>(
        "/meet/undo",
        { undoToken },
        { timeoutMs: MEET_REQUEST_TIMEOUT_MS },
      ),
    onSuccess: () => invalidateMyMeetPartners(qc),
  });
}

/** 出会い数ランキング（運営用・名前入りで全員）。運営用の画面（/meet-ranking/staff）が使う。
 * 出会いが記録されると合図（topic `meet-ranking`）で取り直す。定期の取り直しはしない */
export function useMeetRanking(eventId: string, enabled: boolean) {
  const query = useQuery({
    queryKey: ["event", eventId, "meet-ranking"],
    enabled: Boolean(eventId) && enabled,
    queryFn: () => api.get<MeetRankingStaff>(`/events/${eventId}/meets/ranking`),
    refetchOnWindowFocus: true,
  });
  useEventSignal(enabled ? query.data?.signal : null, () => query.refetch(), { eventId });
  return query;
}

/** 参加者向けの出会いランキング (#418)。投影ページ・詳細パネルが使う。
 *
 * 設定がオフのイベント・非メンバーには 404 が返る（存在ごと隠す門はサーバー側）。
 * 404 の間は合図の購読先も無いので取り直さない。設定が後からオンになったケースは
 * イベント情報の再取得で enabled が立ち直ってから拾う */
export function useMeetRankingLive(eventId: string, enabled: boolean, watch = false) {
  const query = useQuery({
    queryKey: ["event", eventId, "meet-ranking-live"],
    enabled: Boolean(eventId) && enabled,
    queryFn: () =>
      api.get<MeetRankingLive>(`/events/${eventId}/meets/ranking/live`),
    refetchOnWindowFocus: true,
  });
  // watch は投影ページ（/meet-ranking/screen）だけが立てる: 応答の `signal`（topic `meet-ranking`）の
  // 合図で取り直す（D-POLL-MIN 第5段階 5b-2）。映しているライブのランキングが止まっていては意味がなく、
  // プロジェクターの前には誰もいないため。詳細ページの小カードは開いたとき・タブ復帰で取り直す
  // 目隠しモードでは、詳細ページの小カードも合図で取り直す（運営が明かした名前を参加者のスマホにもすぐ出す。
  // オーナー 2026-11-27「１回開くとみんなにも見える」）。参加者全員なのでばらして取り直す
  const blind = query.data?.mode === "blind";
  useEventSignal(watch || blind ? query.data?.signal : null, () => query.refetch(), {
    eventId,
    jitterMs: watch ? 0 : PARTICIPANT_SIGNAL_JITTER_MS,
  });
  return query;
}

/** 運営: 目隠しモードで名前を明かす／目隠しに戻す。明かすと全員に見える（合図で各画面が取り直す）。
 *
 * 押した画面は合図→取り直しを待たない（オーナー 2026-11-29「目隠し解除が異常に遅い」）:
 * - 隠す: 押した瞬間に手元の行を目隠しに戻す（名前を消すだけなので先に書いてよい）
 * - 明かす: 応答に名前入りの行が付いてくるので、それをそのまま書き込む（往復1回で名前が出る）
 * そのあと裏で取り直して、サーバーの今と揃える */
export function useMeetReveal(eventId: string) {
  const qc = useQueryClient();
  const key = ["event", eventId, "meet-ranking-live"];
  const edit = (fn: (rows: MeetRankingBlindRow[]) => MeetRankingBlindRow[]) =>
    qc.setQueryData<MeetRankingLive>(key, (old) => (old?.mode === "blind" ? { ...old, ranking: fn(old.ranking) } : old));
  return useMutation({
    mutationFn: (input: MeetRevealInput) =>
      api.post<MeetRevealResult>(`/events/${eventId}/meets/ranking/reveal`, input),
    onMutate: async (input) => {
      if (input.action !== "hide") return;
      await qc.cancelQueries({ queryKey: key });
      edit((rows) => rows.map((r) => (r.rank === input.rank && r.revealed ? { rank: r.rank, count: r.count, revealed: false } : r)));
    },
    onSuccess: (result, input) => {
      const shown = result.rows;
      if (input.action === "rank" && shown?.length) {
        edit((rows) => {
          // 同順位の行の並びを、明かした人たちで置き換える（数が合わないときは取り直しに任せる）
          const at = rows.flatMap((r, i) => (r.rank === input.rank ? [i] : []));
          if (at.length !== shown.length) return rows;
          const next = [...rows];
          at.forEach((i, k) => { next[i] = { revealed: true, ...shown[k] }; });
          return next;
        });
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
}
