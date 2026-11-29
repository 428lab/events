import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EventMemberWithUser, ParticipationSlot } from "@eventer/shared";
import { i18next } from "../i18n/index.js";
import { EventMemberList, type MeetFilter } from "./EventMemberList.js";

/**
 * 参加者一覧の「出会った人・まだの人」(#733)。
 *
 * 固定したいこと:
 * - meetPartnerIds を渡さなければ従来の表示のまま（件数・印・絞り込みを出さない）
 * - 件数の分母は自分以外の確定メンバー。印は自分の行に付けない
 * - 「まだ」は確定メンバーだけ。出席チェックのあるイベントでは来場済みを先に、未来場を後ろに薄く
 * - 枠ごとのまとまりの中で絞り込み、空になった枠は隠す。全体が空なら空の文言
 */

function member(
  id: string,
  over: Partial<EventMemberWithUser> = {},
): EventMemberWithUser {
  return {
    id: `m-${id}`,
    eventId: "e-1",
    userId: id,
    role: "participant",
    slotId: null,
    status: "confirmed",
    attended: false,
    attendedAt: null,
    createdAt: 1_700_000_000_000,
    ...over,
    user: {
      id,
      discordId: `d-${id}`,
      username: id,
      globalName: id,
      avatarUrl: null,
      createdAt: 1_700_000_000_000,
    },
  };
}

const ME = "me";

function draw(
  members: EventMemberWithUser[],
  props: {
    meetPartnerIds?: Set<string> | null;
    meetFilter?: MeetFilter;
    onMeetFilterChange?: (f: MeetFilter) => void;
    meetUnmetAvailable?: boolean;
    attendanceCheck?: boolean;
    slots?: ParticipationSlot[];
  } = {},
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, enabled: false } },
  });
  client.setQueryData(["me"], { user: null, isAdmin: false });
  client.setQueryData(["event", "e-1", "members"], members);
  if (props.slots) client.setQueryData(["event", "e-1", "slots"], props.slots);
  const { attendanceCheck = false, slots: _slots, ...meet } = props;
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <EventMemberList
          eventId="e-1"
          isStaff={false}
          showManagementActions={false}
          attendanceCheck={attendanceCheck}
          selfUserId={ME}
          {...meet}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const hrefs = (root: HTMLElement = document.body) =>
  within(root).getAllByRole("link").map((a) => a.getAttribute("href"));

const rowOf = (id: string) => document.querySelector(`a[href="/users/${id}"]`)!.closest("li")!;

const MEMBERS = [
  member(ME),
  member("a"),
  member("b"),
  member("c", { role: "staff" }),
  member("w", { status: "waitlist" }),
  member("p", { status: "applied" }),
  member("l", { status: "lost" }),
  member("x", { status: "canceled" }),
];

afterEach(async () => {
  await act(async () => {
    await i18next.changeLanguage("ja");
  });
});

describe("参加者一覧の出会い (#733)", () => {
  it("meetPartnerIds を渡さなければ、件数・印・絞り込みを出さない（従来の表示）", () => {
    draw(MEMBERS);
    expect(screen.queryByText(/人と出会った/)).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "出会いで絞り込む" })).not.toBeInTheDocument();
    expect(screen.queryByText("出会った")).not.toBeInTheDocument();
    expect(hrefs()).toEqual(MEMBERS.map((m) => `/users/${m.user.username}`));
  });

  it("null を渡しても従来の表示（読み込み前・権限外）", () => {
    draw(MEMBERS, { meetPartnerIds: null, meetFilter: "unmet", meetUnmetAvailable: true });
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(hrefs()).toEqual(MEMBERS.map((m) => `/users/${m.user.username}`));
  });

  it.each([
    ["ja", "3人中2人と出会った"],
    ["en", "Met 2 of 3"],
  ])("%s: 分母は自分以外の確定メンバー（スタッフを含む）。バーも同じ割合", async (lang, text) => {
    await i18next.changeLanguage(lang);
    // 自分自身がペアに入っていても数えない。未確定の人も数えない
    draw(MEMBERS, { meetPartnerIds: new Set(["a", "c", "w", ME]) });
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", String(Math.round((2 / 3) * 100)));
  });

  it("「すべて」は従来の並びのまま、出会った相手の行にだけ印を付ける（自分の行には付けない）", () => {
    draw(MEMBERS, { meetPartnerIds: new Set(["a", "c", ME]), meetUnmetAvailable: true });
    expect(hrefs()).toEqual(MEMBERS.map((m) => `/users/${m.user.username}`));
    expect(within(rowOf("a")).getByText("出会った")).toBeInTheDocument();
    expect(within(rowOf("c")).getByText("出会った")).toBeInTheDocument();
    expect(within(rowOf("b")).queryByText("出会った")).not.toBeInTheDocument();
    expect(within(rowOf(ME)).queryByText("出会った")).not.toBeInTheDocument();
  });

  it("「出会った」は出会った相手だけを出す", () => {
    draw(MEMBERS, { meetPartnerIds: new Set(["a", "c"]), meetFilter: "met", meetUnmetAvailable: true });
    expect(hrefs()).toEqual(["/users/a", "/users/c"]);
  });

  it("「まだ」は確定メンバーだけ（キャンセル待ち・申込中・落選・キャンセルと自分は出さない）", () => {
    draw(MEMBERS, { meetPartnerIds: new Set(["a"]), meetFilter: "unmet", meetUnmetAvailable: true });
    expect(hrefs()).toEqual(["/users/b", "/users/c"]);
    expect(screen.queryByText("未来場")).not.toBeInTheDocument();
  });

  it("出席チェックのあるイベントの「まだ」は、来場済みを先に、未来場を後ろに薄く「未来場」と出す", () => {
    const members = [
      member(ME, { attended: true }),
      member("n1"),
      member("y1", { attended: true }),
      member("n2"),
      member("y2", { attended: true }),
    ];
    draw(members, { meetPartnerIds: new Set(), meetFilter: "unmet", meetUnmetAvailable: true, attendanceCheck: true });
    expect(hrefs()).toEqual(["/users/y1", "/users/y2", "/users/n1", "/users/n2"]);
    for (const id of ["n1", "n2"]) {
      expect(within(rowOf(id)).getByText("未来場")).toBeInTheDocument();
      expect(rowOf(id)).toHaveStyle({ opacity: "0.5" });
    }
    for (const id of ["y1", "y2"]) {
      expect(within(rowOf(id)).queryByText("未来場")).not.toBeInTheDocument();
      expect(rowOf(id)).not.toHaveStyle({ opacity: "0.5" });
    }
  });

  it("「まだ」が使えない時間帯は「まだ」ボタンを出さず、unmet が来ても「すべて」として出す", () => {
    draw(MEMBERS, { meetPartnerIds: new Set(["a"]), meetFilter: "unmet", meetUnmetAvailable: false });
    const group = screen.getByRole("group", { name: "出会いで絞り込む" });
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(["すべて", "出会った"]);
    expect(within(group).getByRole("button", { name: "すべて" })).toHaveAttribute("aria-pressed", "true");
    expect(hrefs()).toEqual(MEMBERS.map((m) => `/users/${m.user.username}`));
  });

  it("切り替えると onMeetFilterChange に値を渡す。選択中をもう一度押しても何も送らない", () => {
    const onChange = vi.fn();
    draw(MEMBERS, { meetPartnerIds: new Set(), meetFilter: "all", meetUnmetAvailable: true, onMeetFilterChange: onChange });
    fireEvent.click(screen.getByRole("button", { name: "まだ" }));
    expect(onChange).toHaveBeenLastCalledWith("unmet");
    fireEvent.click(screen.getByRole("button", { name: "出会った" }));
    expect(onChange).toHaveBeenLastCalledWith("met");
    onChange.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "すべて" }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("枠ごとのまとまりの中で絞り込み、空になった枠は隠す", () => {
    const slots: ParticipationSlot[] = [
      { id: "s1", eventId: "e-1", name: "午前", sortOrder: 0, selectionType: "first_come", capacity: 10,
        confirmedCount: 2, appliedCount: 0, waitlistCount: 0, drawAt: null, staffOnly: false },
      { id: "s2", eventId: "e-1", name: "午後", sortOrder: 1, selectionType: "first_come", capacity: 10,
        confirmedCount: 1, appliedCount: 0, waitlistCount: 0, drawAt: null, staffOnly: false },
    ];
    const members = [
      member(ME, { slotId: "s1" }),
      member("a1", { slotId: "s1" }),
      member("b1", { slotId: "s2" }),
      member("o1"),
    ];
    draw(members, { meetPartnerIds: new Set(["a1"]), meetFilter: "met", meetUnmetAvailable: true, slots });
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["午前（1）"]);
    expect(hrefs(screen.getByRole("list", { name: "午前" }))).toEqual(["/users/a1"]);
  });

  it("空の表示: 誰とも出会っていない（出会った）・全員と出会った（まだ）・参加者が自分だけ", () => {
    const { unmount } = draw(MEMBERS, { meetPartnerIds: new Set(), meetFilter: "met", meetUnmetAvailable: true });
    expect(screen.getByText("まだ誰とも出会っていません")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    unmount();

    const all = draw(MEMBERS, { meetPartnerIds: new Set(["a", "b", "c"]), meetFilter: "unmet", meetUnmetAvailable: true });
    expect(screen.getByText("全員と出会いました")).toBeInTheDocument();
    expect(screen.getByText("3人中3人と出会った")).toBeInTheDocument();
    all.unmount();

    draw([member(ME), member("w", { status: "waitlist" })], { meetPartnerIds: new Set(), meetFilter: "unmet", meetUnmetAvailable: true });
    expect(screen.getByText("ほかの参加者はまだいません")).toBeInTheDocument();
    expect(screen.getByText("0人中0人と出会った")).toBeInTheDocument();
  });
});
