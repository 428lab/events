import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";
import type { MeetRankingLive } from "@eventer/shared";

/** 出会いランキングの投影に、主催者が書いた説明を文字のまま出す（オーナー依頼 2026-11-25） */
const live: { data: MeetRankingLive } = {
  data: { mode: "named", ranking: [], totalRanked: 0, me: null, note: "" },
};
vi.mock("../api/hooks.js", () => ({
  useEvent: () => ({ data: { event: { id: "e1", title: "交流会", meetRanking: "named" } }, isLoading: false, isError: false }),
}));
const revealMutate = vi.fn(() => Promise.resolve({ changed: 1 }));
vi.mock("../api/eventMeetHooks.js", () => ({ useMeetRankingLive: () => live, useMeetReveal: () => ({ mutateAsync: revealMutate, isPending: false }) }));
// ランキングの盤は幅を測る（#683）。jsdom には ResizeObserver が無いので何もしない形で置く
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const { MeetRankingScreenPage } = await import("./MeetRankingScreenPage.js");

const draw = () =>
  render(
    <MemoryRouter initialEntries={["/events/e1/meet-ranking/screen"]}>
      <Routes><Route path="/events/:id/meet-ranking/screen" element={<MeetRankingScreenPage />} /></Routes>
    </MemoryRouter>,
  );

it("説明があれば文字のまま出し（HTML として解釈しない）、空なら出さない", () => {
  live.data = { ...live.data, note: "上位3人に素敵なプレゼント！\n<b>受付</b>で" };
  const { unmount } = draw();
  const note = screen.getByTestId("meet-ranking-note");
  expect(note.textContent).toBe("上位3人に素敵なプレゼント！\n<b>受付</b>で");
  expect(note.querySelector("b")).toBeNull();
  unmount();

  live.data = { ...live.data, note: "" };
  draw();
  expect(screen.queryByTestId("meet-ranking-note")).toBeNull();
});

/** 目隠しモード（オーナー依頼 2026-11-27）。明かしていない行は「？？？」、明かした行は名前。
 * 運営（canReveal）だけ、行を押すたびに 明かす／隠す が切り替わる。投影に写るのでガイドやボタンは出さない */
it("目隠し: 運営は行を押すと明かし、もう1回押すと隠す。ガイドやボタンは出さない", () => {
  const ranking = [
    { rank: 1, count: 3, revealed: false as const },
    { rank: 2, count: 2, revealed: true as const, userId: "u2", username: "hana", name: "はな", avatarUrl: null },
  ];
  live.data = { mode: "blind", ranking, totalRanked: 2, me: null, note: "", canReveal: false };
  const { unmount } = draw();
  expect(screen.getByText("？？？")).toBeTruthy();
  expect(screen.getByText("はな")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "1位の名前を見せる" })).toBeNull();
  expect(screen.queryByRole("button", { name: "2位の名前を隠す" })).toBeNull();
  unmount();

  live.data = { mode: "blind", ranking, totalRanked: 2, me: null, note: "", canReveal: true };
  draw();
  // 画面に出る文字は盤とタイトルだけ（「名前を見せる」などのボタンやヒントは無い）
  expect(screen.queryByText(/目隠し中|全員を見せる|目隠しに戻す/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "1位の名前を見せる" }));
  expect(revealMutate).toHaveBeenLastCalledWith({ action: "rank", rank: 1 });
  fireEvent.click(screen.getByRole("button", { name: "2位の名前を隠す" }));
  expect(revealMutate).toHaveBeenLastCalledWith({ action: "hide", rank: 2 });
});

/** オーナー 2026-11-29（Nostrasia 当日）: 「投影が10位までしかなくて30位とかも必要だった」
 * 「目隠し解除が異常に遅い」「押せたのかわからず2回押して元に戻ることも」 */
it("投影は10位より下も全員並べる", () => {
  const ranking = Array.from({ length: 30 }, (_, i) => ({ rank: i + 1, count: 40 - i, revealed: false as const }));
  live.data = { mode: "blind", ranking, totalRanked: 30, me: null, note: "", canReveal: true };
  draw();
  expect(screen.getByRole("button", { name: "30位の名前を見せる" })).toBeTruthy();
});

it("押した行はすぐめくれ始め、名前が届くまでに同じ行をもう1回押しても隠す方向に戻らない", async () => {
  revealMutate.mockClear();
  let resolve: (v: { changed: number }) => void = () => undefined;
  revealMutate.mockImplementationOnce(() => new Promise<{ changed: number }>((r) => { resolve = r; }));
  const ranking = [{ rank: 1, count: 3, revealed: false as const }];
  live.data = { mode: "blind", ranking, totalRanked: 1, me: null, note: "", canReveal: true };
  const { rerender } = draw();
  const row = screen.getByRole("button", { name: "1位の名前を見せる" });
  fireEvent.click(row);
  // 応答を待たずに、押した行が「めくっている」状態になる（押せた合図）
  expect(row.getAttribute("aria-busy")).toBe("true");
  fireEvent.click(row);
  expect(revealMutate).toHaveBeenCalledTimes(1);

  // 名前が届いて行が明かされた直後に、反応を待ちきれず2回目を押しても隠さない
  await act(async () => { resolve({ changed: 1 }); });
  live.data = {
    mode: "blind",
    ranking: [{ rank: 1, count: 3, revealed: true as const, userId: "u1", username: "taro", name: "たろう", avatarUrl: null }],
    totalRanked: 1, me: null, note: "", canReveal: true,
  };
  rerender(
    <MemoryRouter initialEntries={["/events/e1/meet-ranking/screen"]}>
      <Routes><Route path="/events/:id/meet-ranking/screen" element={<MeetRankingScreenPage />} /></Routes>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: "1位の名前を隠す" }));
  expect(revealMutate).toHaveBeenCalledTimes(1);
});
