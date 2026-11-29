import { useCallback, useRef, useState } from "react";
import type { MeetRevealInput } from "@eventer/shared";

/** 押したあと、同じ行を「戻す」向きに受け付けない時間（ミリ秒）。
 * 反応が無いと思って2回押し、明かしたのにすぐ目隠しに戻ってしまうのを防ぐ（オーナー 2026-11-29） */
export const REVEAL_GUARD_MS = 1500;

/**
 * 投影の目隠しの行を押したときの扱い（オーナー 2026-11-29「インタラクションが無いので押せたのか
 * わからず2回押して元に戻ることも」「目隠し解除が異常に遅い」）。
 *
 * - 押した行は、その場で「めくっている」状態にする（`opening`）。投影にガイドは出せないので、
 *   行がすぐ動くこと自体が押せた合図になる。名前は応答が来た時点で出る
 * - 押した直後（REVEAL_GUARD_MS の間）は、同じ順位への逆向きの押下を無視する。
 *   向きは押した時点の意図で決める（古いデータの hidden を見て反転させない）
 * - 同じ順位の送信中の押下も無視する（ほかの順位は押せる）
 */
export function useRevealToggle(send: (input: MeetRevealInput) => Promise<unknown>, now: () => number = Date.now) {
  // 順位 → 最後に押した向きと時刻
  const last = useRef(new Map<number, { reveal: boolean; at: number }>());
  const pending = useRef(new Set<number>());
  const [opening, setOpening] = useState<ReadonlySet<number>>(new Set());

  const setOpen = (rank: number, on: boolean) =>
    setOpening((prev) => {
      const next = new Set(prev);
      if (on) next.add(rank);
      else next.delete(rank);
      return next;
    });

  const toggle = useCallback(
    (rank: number, hidden: boolean | undefined) => {
      const reveal = Boolean(hidden);
      const prev = last.current.get(rank);
      // 送信中、または押した直後に逆向きに押した → 2回押しとみなして無視する
      if (pending.current.has(rank)) return;
      if (prev && prev.reveal !== reveal && now() - prev.at < REVEAL_GUARD_MS) return;
      last.current.set(rank, { reveal, at: now() });
      pending.current.add(rank);
      if (reveal) setOpen(rank, true);
      void send(reveal ? { action: "rank", rank } : { action: "hide", rank })
        .catch(() => undefined)
        .finally(() => {
          pending.current.delete(rank);
          setOpen(rank, false);
        });
    },
    // send は呼び出し側で毎回作られても、押した時点のものを使えばよい
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [send],
  );

  return { toggle, opening };
}
