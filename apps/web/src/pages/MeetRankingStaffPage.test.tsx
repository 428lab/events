import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";

/** 出会いランキング（運営用）。投影とは別の、スタッフの手元用（オーナー 2026-11-29）。
 * 全員を名前入りで出し、目隠しを開く操作は置かない（オーナー決定） */
const state = vi.hoisted(() => ({ myRole: "staff" as string | null }));
vi.mock("../api/hooks.js", () => ({
  useEvent: () => ({ data: { event: { id: "e1", title: "Nostrasia", meetRanking: "blind", meetPrizes: true }, myRole: state.myRole } }),
}));
vi.mock("../api/eventMeetHooks.js", () => ({
  useMeetRanking: (_id: string, enabled: boolean) => ({
    data: enabled
      ? {
          ranking: Array.from({ length: 30 }, (_, i) => ({
            rank: i + 1, userId: `u${i}`, username: `user${i}`, name: `参加者${i + 1}`, avatarUrl: null, count: 40 - i,
          })),
          signal: null,
        }
      : undefined,
  }),
}));
vi.mock("../components/EventBreadcrumbs.js", () => ({ EventBreadcrumbs: () => null }));
const { MeetRankingStaffPage } = await import("./MeetRankingStaffPage.js");

const draw = () =>
  render(
    <MemoryRouter initialEntries={["/events/e1/meet-ranking/staff"]}>
      <Routes><Route path="/events/:id/meet-ranking/staff" element={<MeetRankingStaffPage />} /></Routes>
    </MemoryRouter>,
  );

it("スタッフには全員を名前入りで出し、投影・景品デスクへの入口はあるが、目隠しを開く操作は無い", () => {
  state.myRole = "staff";
  draw();
  const list = screen.getByTestId("meet-ranking-staff-list");
  expect(within(list).getByText("参加者1")).toBeTruthy();
  expect(within(list).getByText("参加者30")).toBeTruthy();
  expect(screen.getByRole("link", { name: "投影画面を開く" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "景品の引き換え" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /名前を見せる|名前を隠す/ })).toBeNull();
});

it("スタッフ以外には出さない", () => {
  state.myRole = null;
  draw();
  expect(screen.getByText("出会いランキング（運営用）はスタッフ専用です。")).toBeTruthy();
  expect(screen.queryByTestId("meet-ranking-staff-list")).toBeNull();
});
