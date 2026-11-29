import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { i18next } from "../i18n/index.js";
import { EventDetailPage } from "./EventDetailPage.js";

const state = vi.hoisted(() => ({
  role: "participant" as string | null,
  canChat: true,
  game: "running" as string | undefined,
  bingo: false,
  reach: false,
  query: vi.fn(),
  visibility: "public", access: false,
  status: "published", publish: vi.fn(), publishAt: null as number | null, cancel: vi.fn(),
}));
vi.mock("../api/hooks.js", () => ({
  // 参加者一覧の出会い (#733) がページで参加者を読む。一覧自体は置き換えてあるので空でよい
  useEventMembers: () => ({ data: undefined }),
  useMe: () => ({ data: { id: "me", isAdmin: true } }),
  useEvent: () => ({ data: {
    event: {
      id: "event", title: "イベント", description: "説明の本文", status: state.status,
      startsAt: 1_800_000_000_000, endsAt: 1_800_003_600_000,
      venueType: "offline", venueOffline: "確認用会場", registrationDeadline: null,
      visibility: state.visibility, scheduling: false, contestMode: false, meetRanking: "off", meetPrizes: false, warikanEnabled: false,
      publishAt: state.publishAt, accessRevision: 4,
    }, myRole: state.role, canManageAccess: state.access,
  } }),
  usePublishEvent: () => ({ isPending: false, mutate: state.publish }),
  useCancelScheduledPublish: () => ({ isPending: false, isError: false, error: null, mutate: state.cancel }),
  eventImageUrl: () => null,
}));
vi.mock("../api/eventMeetHooks.js", () => ({ useMyMeetPartners: () => ({ data: undefined, isFetched: false }) }));
vi.mock("../api/bingoHooks.js", () => ({
  useBingoState: (id: string, enabled: boolean) => {
    state.query(id, enabled);
    return { data: state.game ? {
      status: state.game, counts: { cards: 30, bingo: 2, reach: 4 },
      me: { bingo: state.bingo, reach: state.reach },
    } : undefined };
  },
}));
vi.mock("../lib/useEventChatAccess.js", () => ({
  useEventChatAccess: () => ({ canChat: state.canChat, chatAvailable: false }),
}));
vi.mock("../api/analyticsHooks.js", () => ({ useRecordView: () => {} }));
vi.mock("../api/inquiryHooks.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/inquiryHooks.js")>()),
  useEventInquiryUnreadCount: () => ({ data: 0 }),
}));
// 配置の検証対象は実ページと実BingoPanel。周辺セクションの取得・副作用は置き換える。
vi.mock("../components/SchedulePanel.js", () => ({ SchedulePanel: () => null }));
vi.mock("../components/ShareButton.js", () => ({ ShareButton: () => null }));
vi.mock("../components/EntranceQrButton.js", () => ({ EntranceQrButton: () => null, useCanShowEntranceQr: () => false }));
vi.mock("../components/EventPhotos.js", () => ({ EventPhotos: () => null }));
vi.mock("../components/EventComments.js", () => ({ EventComments: () => null }));
vi.mock("../components/EventSchedule.js", () => ({ EventSchedule: () => <section aria-label="タイムテーブル" /> }));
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
vi.mock("../components/EventMemberList.js", () => ({ EventMemberList: () => null }));
vi.mock("../components/EventSubmissions.js", () => ({ EventSubmissions: () => null }));
vi.mock("../components/TeamPicker.js", () => ({ TeamPicker: () => null }));
vi.mock("../components/PresentedDecks.js", () => ({ PresentedDecks: () => null }));
vi.mock("../components/WarikanSummaryCard.js", () => ({ WarikanSummaryCard: () => null }));
vi.mock("../api/warikanHooks.js", () => ({ useWarikan: () => ({ isSuccess: false }) }));

beforeEach(() => {
  state.visibility = "public"; state.access = false;
  state.status = "published"; state.publish.mockClear(); state.publishAt = null; state.cancel.mockClear();
  state.role = "participant";
  state.canChat = true;
  state.game = "running";
  state.bingo = false;
  state.reach = false;
  state.query.mockClear();
});
function mount(hash = "") {
  const element = () => <MemoryRouter initialEntries={[`/events/event${hash}`]}>
    <Routes><Route path="/events/:id" element={<EventDetailPage />} /></Routes>
  </MemoryRouter>;
  const view = render(element());
  return { ...view, refresh: () => view.rerender(element()) };
}

describe("ビンゴ会場への目立つ入口 (#500)", () => {
  it.each(["setup", "running"])("%sは説明・会場の直後、タイムテーブルより前に1か所だけ表示する", (status) => {
    state.game = status;
    mount();
    const sections = screen.getAllByRole("region", { name: "ビンゴ会場" });
    expect(sections).toHaveLength(1);
    const section = sections[0]!;
    const venue = screen.getByText(/確認用会場/);
    const schedule = screen.getByRole("region", { name: "タイムテーブル" });
    expect(venue.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(section.compareDocumentPosition(schedule) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const button = screen.getByRole("link", { name: "ビンゴ会場へ" });
    expect(button).toHaveAttribute("href", "/events/event/bingo");
    expect(button).toHaveClass("MuiButton-contained", "MuiButton-sizeLarge");
  });

  it("終了済みで開くとタイムテーブルの後ろに1か所だけ表示する", () => {
    state.game = "ended";
    mount();
    const sections = screen.getAllByRole("region", { name: "ビンゴ会場" });
    expect(sections).toHaveLength(1);
    const schedule = screen.getByRole("region", { name: "タイムテーブル" });
    expect(schedule.compareDocumentPosition(sections[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("link", { name: "ビンゴ会場へ" })).toHaveAttribute("href", "/events/event/bingo");
  });

  it("開いたまま終了・リセットすると状態と配置が一緒に切り替わり、重複しない", () => {
    const view = mount();
    for (const status of ["ended", "setup", "running", "ended"]) {
      state.game = status;
      view.refresh();
      const sections = screen.getAllByRole("region", { name: "ビンゴ会場" });
      expect(sections).toHaveLength(1);
      const schedule = screen.getByRole("region", { name: "タイムテーブル" });
      const [before, after] = status === "ended" ? [schedule, sections[0]!] : [sections[0]!, schedule];
      expect(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.getByText(status === "ended" ? "終了" : status === "setup" ? "受付中" : "抽選中")).toBeInTheDocument();
    }
  });

  it.each(["participant", "judge", "observer", null])("%sには抽選操作を出さない（サイト管理者も同じ）", (role) => {
    state.role = role;
    mount();
    expect(screen.queryByRole("link", { name: "抽選を操作する" })).toBeNull();
    expect(screen.queryByRole("button", { name: "運営" })).toBeNull();
  });

  it("staffにも会場だけを出し、運営はタイトル付近の文字ボタンに分離する (#613)", () => {
    state.role = "staff";
    mount();
    expect(screen.queryByRole("link", { name: "抽選を操作する" })).toBeNull();
    const management = screen.getByRole("button", { name: "運営" });
    expect(management).toHaveTextContent("運営");
    expect(within(management).queryByTestId("SettingsIcon")).toBeNull();
    expect(screen.getAllByRole("link", { name: "ビンゴ会場へ" })).toHaveLength(1);
  });

  it.each([["setup", "受付中"], ["running", "抽選中"], ["ended", "終了"]])("%sの状態を明示する", (status, label) => {
    state.game = status;
    mount();
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it.each([undefined, "none"])("ゲームなし (%s) は表示しない", (status) => {
    state.game = status;
    mount();
    expect(screen.queryByRole("region", { name: "ビンゴ会場" })).toBeNull();
  });

  it.each(["running", "ended"])("参加未確定なら%sのキャッシュがあっても取得・表示しない", (status) => {
    state.game = status;
    state.canChat = false;
    mount();
    expect(state.query).toHaveBeenLastCalledWith("event", false);
    expect(screen.queryByRole("region", { name: "ビンゴ会場" })).toBeNull();
  });

  it.each(["reach", "bingo"])("自分の%sを残す", (kind) => {
    state.reach = kind === "reach";
    state.bingo = kind === "bingo";
    mount();
    expect(screen.getByText(kind === "reach" ? "リーチ！" : "ビンゴ！")).toBeInTheDocument();
  });

  it("言語切替で見出し・状態・操作も切り替わる", async () => {
    state.role = "staff";
    mount();
    await act(() => i18next.changeLanguage("en"));
    expect(screen.getByRole("region", { name: "Bingo" })).toBeInTheDocument();
    expect(screen.getByText("Drawing numbers")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Run the draw" })).toBeNull();
    expect(screen.getByRole("button", { name: "Event operations" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open bingo" })).toHaveAttribute("href", "/events/event/bingo");
  });
});


it("preserves the private nonstaff access-manager entrance without granting public/admin access", () => {
  state.role = null; state.access = true; state.visibility = "private";
  const view = mount("#contest-operations");
  expect(document.activeElement).toHaveAttribute("id", "contest-operations");
  // 招待の権限だけの人には「招待」だけ。運営メニューは出さない (#613)
  expect(screen.getAllByRole("link", { name: "招待" })).toHaveLength(1);
  expect(screen.getByRole("link", { name: "招待" })).toHaveAttribute("id", "contest-operations");
  expect(screen.getByRole("link", { name: "招待" })).toHaveAttribute("href", "/events/event/manage#invites");
  expect(screen.queryByRole("button", { name: "運営" })).toBeNull();
  state.visibility = "public"; view.refresh();
  expect(screen.queryByRole("link", { name: "招待" })).toBeNull();
  state.visibility = "private"; state.access = false; view.refresh();
  expect(screen.queryByRole("link", { name: "招待" })).toBeNull();
});

it("staff が下書きを開くと上部に注意文と「公開する」が出て、押すと公開する (#613)", () => {
  state.role = "staff"; state.status = "draft";
  const view = mount();
  expect(screen.getByRole("alert")).toHaveTextContent("このイベントは下書きです。");
  fireEvent.click(screen.getByRole("button", { name: "公開する" }));
  expect(state.publish).toHaveBeenCalledWith("event");
  // 参加者には注意文も公開ボタンも出さない
  state.role = "participant"; view.refresh();
  expect(screen.queryByText(/このイベントは/)).toBeNull();
  expect(screen.queryByRole("button", { name: "公開する" })).toBeNull();
});

it("予約公開がある下書きは、公開予定の案内と「今すぐ公開」「予約を取り消す」になり、「公開する」は出さない (#613/#624)", () => {
  state.role = "staff"; state.status = "draft"; state.publishAt = 1_799_000_000_000;
  const view = mount();
  expect(screen.queryByText(/このイベントは下書きです/)).toBeNull();
  expect(screen.getByText(/に自動で公開されます/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "公開する" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "今すぐ公開" }));
  expect(state.publish).toHaveBeenCalledWith("event");
  fireEvent.click(screen.getByRole("button", { name: "予約を取り消す" }));
  expect(state.cancel).toHaveBeenCalledWith({ id: "event", expectedAccessRevision: 4 });
  // 参加者には案内もボタンも出さない
  state.role = "participant"; view.refresh();
  expect(screen.queryByText(/に自動で公開されます/)).toBeNull();
  expect(screen.queryByRole("button", { name: "今すぐ公開" })).toBeNull();
  expect(screen.queryByRole("button", { name: "運営" })).toBeNull();
  expect(screen.queryByRole("link", { name: "編集" })).toBeNull();
  state.publishAt = null;
});
