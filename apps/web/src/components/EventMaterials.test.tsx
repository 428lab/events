import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ScheduleItem, TalkMaterial, TalkMaterialsResponse } from "@eventer/shared";

/** 発表資料の欄（docs/talk-materials.md）。コマの資料・コマに紐付けたスライド・参加者が出した資料を
 * 1つの一覧にし、資料が無くても出せる人には欄を出す（オーナー 2026-11-29） */

const { getMock, postMock, putMock } = vi.hoisted(() => ({ getMock: vi.fn(), postMock: vi.fn(), putMock: vi.fn() }));

vi.mock("../api/client.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client.js")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      get: (...args: unknown[]) => getMock(...args),
      post: (...args: unknown[]) => postMock(...args),
      put: (...args: unknown[]) => putMock(...args),
    },
  };
});

const { EventMaterials } = await import("./EventMaterials.js");

const ME = { id: "u-1", username: "me", globalName: "わたし", avatarUrl: null };
const SPEAKER = { id: "u-2", username: "sp", globalName: "登壇者", avatarUrl: null };

const slot = (over: Partial<ScheduleItem> = {}): ScheduleItem => ({
  id: "it-1", eventId: "e-1", title: "LT 1", description: "", durationMin: 10, startsAt: null,
  speaker: SPEAKER, speakerUserId: SPEAKER.id, speakerName: "", materialUrl: "", materialOgImage: "",
  sortOrder: 0, placement: "all", visibility: "public", trackIds: [], ...over,
});

const posted = (over: Partial<TalkMaterial> = {}): TalkMaterial => ({
  id: "m-1", title: "飛び込みLT", url: "https://example.org/walkin", ogImage: "",
  poster: { id: ME.id, username: ME.username, name: "わたし", avatarUrl: null }, scheduleItem: null, mine: true, ...over,
});

let items: ScheduleItem[] = [];
let talk: TalkMaterialsResponse = { materials: [], canPost: false, canManage: false };

function draw() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <EventMaterials eventId="e-1" showManagementActions={false} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  items = [];
  talk = { materials: [], canPost: false, canManage: false };
  getMock.mockReset();
  postMock.mockReset();
  putMock.mockReset();
  getMock.mockImplementation(async (path: string) => {
    if (path === "/auth/me") return { user: ME, isAdmin: false };
    if (path === "/events/e-1/timetable") return { items, tracks: [], version: 1 };
    if (path === "/events/e-1/talk-materials") return talk;
    if (path === "/decks/mine") return { decks: [{ id: "d-1", slug: "mine1", title: "わたしのLT", slideCount: 3, updatedAt: 1 }] };
    throw new Error(`unexpected path: ${path}`);
  });
  postMock.mockResolvedValue({ id: "m-new" });
});

describe("発表資料の欄", () => {
  it("コマに紐付けたスライドしか無くても欄が出て、そのスライドの OG 画像付きで /d/:slug を開ける", async () => {
    items = [slot({ liveDeck: { id: "d-9", slug: "s9", title: "B のスライド", slideCount: 4, ogImageVersion: 5 } })];
    draw();
    const link = await screen.findByRole("link", { name: /LT 1/ });
    expect(link).toHaveAttribute("href", "/d/s9");
    expect(link).not.toHaveAttribute("target");
    expect(document.querySelector("#materials")).not.toBeNull();
    expect(document.querySelector('img[src="/api/decks/d-9/og-image?v=5"]')).not.toBeNull();
    expect(screen.getByText("発表資料")).toBeInTheDocument();
  });

  it("コマの資料 URL・紐付けたスライド・出した資料を1つに並べ、同じものは1枚にまとめる", async () => {
    items = [
      slot({ id: "it-1", title: "基調", materialUrl: "https://example.org/keynote" }),
      // 資料 URL と紐付けたスライドが同じなら1枚
      slot({ id: "it-2", title: "LT 2", materialUrl: `${window.location.origin}/d/s2`, liveDeck: { id: "d-2", slug: "s2", title: "x", slideCount: 1, ogImageVersion: null } }),
    ];
    talk = {
      materials: [
        posted(),
        // コマに付けて、そのコマの資料と同じものになった資料は重ねない
        posted({ id: "m-2", title: "基調（再掲）", url: "https://example.org/keynote/", scheduleItem: { id: "it-1", title: "基調" }, mine: false }),
      ],
      canPost: true,
      canManage: false,
    };
    draw();
    expect(await screen.findByRole("link", { name: /飛び込みLT/ })).toHaveAttribute("href", "https://example.org/walkin");
    expect(screen.getAllByRole("link", { name: /基調/ })).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: /LT 2/ })).toHaveLength(1);
    expect(screen.queryByText("基調（再掲）")).toBeNull();
  });

  it("枠に付けた自分のスライドは、枠の資料 URL（絶対 URL）と同じなら1枚にまとめる", async () => {
    const url = `${window.location.origin}/d/mine1`;
    items = [slot({ id: "it-1", title: "LT枠", materialUrl: url })];
    talk = { materials: [posted({ title: "飛び込みLT", url, scheduleItem: { id: "it-1", title: "LT枠" } })], canPost: true, canManage: false };
    draw();
    expect(await screen.findByRole("link", { name: /LT枠/ })).toHaveAttribute("href", url);
    expect(screen.queryByText("飛び込みLT")).toBeNull();
  });

  it("資料が無くても出せる人には欄と「発表資料を出す」が出て、自分のスライドを選んで出せる", async () => {
    talk = { materials: [], canPost: true, canManage: false };
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "発表資料を出す" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("発表のタイトル"), { target: { value: "飛び込みLT" } });
    fireEvent.click(await within(dialog).findByRole("radio", { name: /わたしのLT/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "出す" }));
    await waitFor(() => expect(postMock).toHaveBeenCalledWith("/events/e-1/talk-materials", { title: "飛び込みLT", deckSlug: "mine1" }));
  });

  it("資料が無く、出せない人には欄を出さない", async () => {
    draw();
    await waitFor(() => expect(getMock).toHaveBeenCalledWith("/events/e-1/talk-materials"));
    expect(screen.queryByText("発表資料")).toBeNull();
  });

  it("枠に付ける操作は運営にだけ出る", async () => {
    items = [slot({ id: "it-1", title: "LT枠" })];
    talk = { materials: [posted({ mine: false })], canPost: true, canManage: true };
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "直す" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "タイムテーブルの枠に付ける" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "LT枠" }));
    await waitFor(() => expect(putMock).toHaveBeenCalledWith("/events/e-1/talk-materials/m-1/schedule-item", { scheduleItemId: "it-1" }));
  });

  it("運営でない人には、自分の資料にも枠に付ける操作が出ない", async () => {
    items = [slot({ id: "it-1", title: "LT枠" })];
    talk = { materials: [posted()], canPost: true, canManage: false };
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "直す" }));
    expect(await screen.findByRole("menuitem", { name: "直す" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "タイムテーブルの枠に付ける" })).toBeNull();
  });

  it("運営には、非公開の配信スライドに「非公開」の印が付く", async () => {
    items = [slot({ liveDeck: { id: "d-9", slug: "s9", title: "B のスライド", slideCount: 4, ogImageVersion: 5 }, liveDeckPublic: false })];
    draw();
    await screen.findByRole("link", { name: /LT 1/ });
    expect(screen.getByText("非公開")).toBeInTheDocument();
  });
});
