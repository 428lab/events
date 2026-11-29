import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../i18n/index.js";
import { EventDetailPage } from "./EventDetailPage.js";

/**
 * イベント画面の「出会った人・まだの人」(#733)。
 * - 上部の1行は、確定メンバーで記録できる時間帯だけ（出会いQRボタンと同じ条件）。ランキングがオフでも出す
 * - 件数・印は開始30分前から、終了後も出す。「まだ」は記録できる時間帯だけ
 * - `?meets=` を一覧の絞り込みに反映し、切り替えは replace で他のクエリを残す
 */

type MemberListProps = {
  meetPartnerIds: Set<string> | null;
  meetFilter: string;
  meetUnmetAvailable: boolean;
  selfUserId?: string;
  onMeetFilterChange: (f: string) => void;
};

const state = vi.hoisted(() => ({
  data: {} as Record<string, unknown>,
  canChat: true,
  partners: undefined as { userIds: string[] } | undefined,
  enabledCalls: [] as boolean[],
  listProps: null as MemberListProps | null,
}));

const confirmed = (id: string, status = "confirmed") => ({ id: `m-${id}`, userId: id, status, user: { id } });
const MEMBERS = [confirmed("me"), confirmed("a"), confirmed("b"), confirmed("c"), confirmed("w", "waitlist")];

vi.mock("../api/hooks.js", () => ({
  useEventMembers: () => ({ data: MEMBERS }),
  useMe: () => ({ data: { id: "me", username: "me" } }),
  useEvent: () => ({ data: state.data }),
  usePublishEvent: () => ({ isPending: false, mutate: vi.fn() }),
  eventImageUrl: () => null,
}));
vi.mock("../api/eventMeetHooks.js", () => ({
  useMyMeetPartners: (_id: string, enabled: boolean) => {
    state.enabledCalls.push(enabled);
    return { data: enabled ? state.partners : undefined, isFetched: enabled && Boolean(state.partners) };
  },
}));
vi.mock("../api/bingoHooks.js", () => ({ useBingoState: () => ({ data: undefined }) }));
vi.mock("../lib/useEventChatAccess.js", () => ({
  useEventChatAccess: () => ({ canChat: state.canChat, chatAvailable: false }),
}));
vi.mock("../api/analyticsHooks.js", () => ({ useRecordView: () => {} }));
vi.mock("../api/inquiryHooks.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/inquiryHooks.js")>()),
  useEventInquiryUnreadCount: () => ({ data: 0 }),
}));
vi.mock("../components/SchedulePanel.js", () => ({ SchedulePanel: () => null }));
vi.mock("../components/AddToCalendarButton.js", () => ({ AddToCalendarButton: () => null }));
vi.mock("../components/EntranceQrButton.js", () => ({ EntranceQrButton: () => null, useCanShowEntranceQr: () => false }));
vi.mock("../components/MeetQrButton.js", () => ({
  MeetQrButton: ({ show }: { show: boolean }) => (show ? <span>出会いQR</span> : null),
}));
vi.mock("../components/EventPhotos.js", () => ({ EventPhotos: () => null }));
vi.mock("../components/EventComments.js", () => ({ EventComments: () => null }));
vi.mock("../components/EventSchedule.js", () => ({ EventSchedule: () => null }));
vi.mock("../components/EventMaterials.js", () => ({ EventMaterials: () => null }));
vi.mock("../components/EventFeedback.js", () => ({ EventFeedback: () => null }));
vi.mock("../components/EventQa.js", () => ({ EventQa: () => null }));
vi.mock("../components/MeetRanking.js", () => ({ MeetRankingPanel: () => null }));
vi.mock("../components/MeetPrizes.js", () => ({ MeetPrizePanel: () => null }));
vi.mock("../components/VenueOffers.js", () => ({ OfferVenueButton: () => null, VenueOfferPanel: () => null }));
vi.mock("../components/EventStaffInvitesCard.js", () => ({ EventStaffInvitesCard: () => null }));
vi.mock("../components/EventActionButtons.js", () => ({ EventActionButtons: () => null }));
vi.mock("../components/EventAwards.js", () => ({ EventAwards: () => null }));
vi.mock("../components/EventJoinPanel.js", () => ({ EventJoinPanel: () => null }));
vi.mock("../components/EventMemberList.js", () => ({
  EventMemberList: (props: MemberListProps) => {
    state.listProps = props;
    return <div data-testid="member-list" />;
  },
}));
vi.mock("../components/EventSubmissions.js", () => ({ EventSubmissions: () => null }));
vi.mock("../components/TeamPicker.js", () => ({ TeamPicker: () => null }));
vi.mock("../components/PresentedDecks.js", () => ({ PresentedDecks: () => null }));
vi.mock("../components/EventStaffActions.js", () => ({ EventStaffActions: () => null, ScheduledPublishNotice: () => null }));
vi.mock("../components/WarikanSummaryCard.js", () => ({ WarikanSummaryCard: () => null }));
vi.mock("../api/warikanHooks.js", () => ({ useWarikan: () => ({ isSuccess: false }) }));

const HOUR = 3600_000;

function setEvent(startsAt: number, endsAt: number, meetRanking = "off") {
  state.data = {
    event: {
      id: "event", slug: "abc12345", title: "イベント", description: "", status: "published",
      startsAt, endsAt,
      venueType: "online", venueOffline: null, venueAddress: null, venueOnline: null,
      registrationDeadline: null, visibility: "public", scheduling: false, contestMode: false,
      meetRanking, meetPrizes: false, warikanEnabled: false, attendanceCheck: false,
    },
    myRole: "participant",
    canManageAccess: false,
  };
}

function LocationProbe() {
  const { search, hash } = useLocation();
  return <output data-testid="location">{`${search}${hash}`}</output>;
}

function draw(url = "/events/event") {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/events/:id" element={<><EventDetailPage /><LocationProbe /></>} />
      </Routes>
    </MemoryRouter>,
  );
}

const location = () => screen.getByTestId("location").textContent ?? "";

beforeEach(() => {
  state.canChat = true;
  state.partners = { userIds: ["a"] };
  state.enabledCalls = [];
  state.listProps = null;
  const now = Date.now();
  setEvent(now - HOUR, now + HOUR);
});

afterEach(() => {
  vi.restoreAllMocks();
  // jsdom には無いので、テストで足したぶんを外す
  delete (Element.prototype as Partial<Element>).scrollIntoView;
});

describe("イベント画面の出会い (#733)", () => {
  it.each(["off", "anonymous", "named", "blind"])(
    "記録できる時間帯の確定メンバーには、上部に件数と「まだの人を見る」を出す（ランキング %s でも同じ）",
    (mode) => {
      const now = Date.now();
      setEvent(now - HOUR, now + HOUR, mode);
      draw();
      // 分母は自分以外の確定メンバー（キャンセル待ちは数えない）
      expect(screen.getByText(/3人中1人と出会った/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "まだの人を見る" })).toBeInTheDocument();
      expect(state.listProps?.meetPartnerIds).toEqual(new Set(["a"]));
      expect(state.listProps?.meetUnmetAvailable).toBe(true);
      expect(state.listProps?.selfUserId).toBe("me");
    },
  );

  it("確定メンバーでなければ、上部の1行も一覧の出会いも出さず、meets/mine も取りに行かない", () => {
    state.canChat = false;
    draw("/events/event?meets=unmet");
    expect(screen.queryByText(/人と出会った/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "まだの人を見る" })).not.toBeInTheDocument();
    expect(state.enabledCalls.every((e) => !e)).toBe(true);
    expect(state.listProps?.meetPartnerIds).toBeNull();
  });

  it("開始30分前より前は取りに行かない", () => {
    const now = Date.now();
    setEvent(now + HOUR, now + 2 * HOUR);
    draw();
    expect(state.enabledCalls.every((e) => !e)).toBe(true);
    expect(state.listProps?.meetPartnerIds).toBeNull();
    expect(screen.queryByText(/人と出会った/)).not.toBeInTheDocument();
  });

  it("開始30分前からは件数・印を出す（記録できる時間帯なので上部の1行も出す）", () => {
    const now = Date.now();
    setEvent(now + 20 * 60_000, now + 2 * HOUR);
    draw();
    expect(state.listProps?.meetPartnerIds).toEqual(new Set(["a"]));
    expect(screen.getByText(/3人中1人と出会った/)).toBeInTheDocument();
  });

  it("記録できる時間帯を過ぎたら、一覧の件数・印は残し、上部の1行と「まだ」は出さない。?meets=unmet は「すべて」", () => {
    const now = Date.now();
    setEvent(now - 6 * HOUR, now - 3 * HOUR);
    draw("/events/event?meets=unmet");
    expect(state.listProps?.meetPartnerIds).toEqual(new Set(["a"]));
    expect(state.listProps?.meetUnmetAvailable).toBe(false);
    expect(state.listProps?.meetFilter).toBe("all");
    expect(screen.queryByRole("button", { name: "まだの人を見る" })).not.toBeInTheDocument();
    expect(screen.queryByText("出会いQR")).not.toBeInTheDocument();
  });

  it.each([
    ["?meets=met", "met"],
    ["?meets=unmet", "unmet"],
    ["?meets=all", "all"],
    ["?meets=bogus", "all"],
    ["", "all"],
  ])("%s を一覧の絞り込みに渡す（知らない値は「すべて」）", (search, expected) => {
    draw(`/events/event${search}`);
    expect(state.listProps?.meetFilter).toBe(expected);
  });

  it("一覧で切り替えると ?meets= を書き換え、?ref= などのクエリと #participants は残す", () => {
    draw("/events/event?ref=abc");
    act(() => state.listProps!.onMeetFilterChange("unmet"));
    expect(location()).toBe("?ref=abc&meets=unmet#participants");
    expect(state.listProps?.meetFilter).toBe("unmet");
    act(() => state.listProps!.onMeetFilterChange("met"));
    expect(location()).toBe("?ref=abc&meets=met#participants");
  });

  it("「まだの人を見る」で ?meets=unmet#participants にし、参加者一覧へスクロールする", () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    draw("/events/event?ref=abc");
    expect(scrolled).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "まだの人を見る" }));
    expect(location()).toBe("?ref=abc&meets=unmet#participants");
    expect(state.listProps?.meetFilter).toBe("unmet");
    const wrapper = document.getElementById("participants");
    expect(wrapper).toContainElement(screen.getByTestId("member-list"));
    expect(scrolled).toContain(wrapper);
  });

  it("#participants で開いたら、出会いのデータが揃ってからスクロールする", () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    state.partners = undefined;
    const { rerender } = draw("/events/event?meets=unmet#participants");
    expect(scrolled).toEqual([]);
    state.partners = { userIds: [] };
    rerender(
      <MemoryRouter initialEntries={["/events/event?meets=unmet#participants"]}>
        <Routes>
          <Route path="/events/:id" element={<><EventDetailPage /><LocationProbe /></>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(scrolled).toContain(document.getElementById("participants"));
  });
});
