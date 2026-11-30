import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { BrowserRouter, MemoryRouter, Route, Routes } from "react-router-dom";
import type { Deck, DeckSlide } from "@eventer/shared";
import { DeckEditorPage } from "./DeckEditorPage.js";
import { ApiError } from "../api/client.js";

/**
 * スライド編集画面の結線 (#466 で責務ごとに分けた)。
 *
 * ページ本体に残したのは「いま何を編集しているか」と各部への結線だけなので、
 * 壊れるとしたらそこ。一覧・レイヤー・設定欄・履歴・自動保存が互いに繋がって
 * いることを、実際に描いて確かめる。
 *
 * キャンバス上の掴んで動かす操作は jsdom には寸法が無く（幅が 0 なので描かれない）
 * ここでは追えない。その中身の式は deckSlides / resizeCorner のテストで押さえている。
 */

const mocks = vi.hoisted(() => ({
  deck: null as Deck | null,
  update: vi.fn(),
  upload: vi.fn(),
  latest: null as Deck | null,
}));

vi.mock("../api/client.js", async (orig) => {
  const real = await orig<typeof import("../api/client.js")>();
  return { ...real, api: { ...real.api, get: vi.fn(async () => mocks.latest) } };
});

// OG 画像の作り直し（canvas）は jsdom では描けない。いつ上げるかは useDeckOgImage.test で押さえる
vi.mock("../lib/useDeckOgImage.js", () => ({ useDeckOgImage: () => undefined }));

vi.mock("../api/deckHooks.js", () => ({
  useDeck: () => ({
    data: mocks.deck,
    isLoading: mocks.deck === null,
    isError: false,
  }),
  useUpdateDeck: () => ({ mutateAsync: mocks.update, isPending: false }),
  useUploadDeckImage: () => ({ mutateAsync: mocks.upload, isPending: false }),
  useUndoDeckAi: () => ({ mutate: vi.fn(), isPending: false, isSuccess: false, isError: false }),
  useIssueEditDeckAgentToken: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
  useRevokeEditDeckAgentToken: () => ({ mutate: vi.fn(), isPending: false }),
}));

function text(id: string, body: string, groupId?: string) {
  return {
    id,
    type: "text" as const,
    x: 0,
    y: 0,
    w: 100,
    h: 50,
    rotation: 0,
    text: body,
    groupId,
  };
}

function draw(slides: DeckSlide[], extra: Partial<Deck> = {}) {
  mocks.deck = {
    id: "d-1",
    slug: "abc",
    ownerId: "u-1",
    title: "テスト",
    content: { slides },
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  };
  return render(
    <MemoryRouter>
      <DeckEditorPage />
    </MemoryRouter>,
  );
}

/** 2ページ。1枚目に文字が2つ */
const twoPages = (groupId?: string): DeckSlide[] => [
  {
    id: "s1",
    background: "#ffffff",
    elements: [text("e1", "ようこそ", groupId), text("e2", "本文", groupId)],
  },
  { id: "s2", background: "#ffffff", elements: [] },
];

/** 1ページに3つ。重なり順は「後ろほど手前」なので 奥→手前 の並び */
const threeStacked = (): DeckSlide[] => [
  {
    id: "s1",
    background: "#ffffff",
    elements: [text("e1", "奥"), text("e2", "中"), text("e3", "手前")],
  },
];

const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByText(name));

/** 最後に保存された1ページ目の並び（奥→手前） */
const savedOrder = (): string[] => {
  const calls = mocks.update.mock.calls;
  return calls[calls.length - 1][0].content.slides[0].elements.map(
    (e: { id: string }) => e.id,
  );
};

/**
 * レイヤー一覧の中だけを見る。
 * 要素の文字はサムネイルにも出るので、範囲を絞らないと取り違える。
 */
const layers = () =>
  within(
    screen.getByText("レイヤー（前面が上）").nextElementSibling as HTMLElement,
  );
const clickLayer = (name: string) =>
  fireEvent.click(layers().getByText(name));
/** 待ち時間を過ぎさせる（履歴の 500ms・保存の 800ms） */
const settle = () => act(async () => { vi.advanceTimersByTime(1500); });

beforeEach(() => {
  vi.useFakeTimers();
  mocks.update.mockReset();
  vi.stubGlobal("scrollTo", vi.fn());
  // jsdom には無いので、幅を測る仕掛けだけ差し替える（測れた幅は 0 のまま）
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("ブラウザの戻る操作と未保存の編集", () => {
  it("保存失敗後のBackで残ることを選べ、編集を再試行してから離脱できる", async () => {
    vi.useRealTimers();
    mocks.deck = {
      id: "d-1", slug: "abc", ownerId: "u-1", title: "テスト",
      content: { slides: twoPages() }, createdAt: 0, updatedAt: 0,
    };
    mocks.update.mockRejectedValueOnce(new Error("PATCH failed")).mockResolvedValue({});
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    vi.spyOn(window, "alert").mockImplementation(() => {});
    window.history.replaceState({}, "", "/decks");
    window.history.pushState({}, "", "/decks/d-1/edit");
    render(<BrowserRouter><Routes>
      <Route path="/decks/d-1/edit" element={<DeckEditorPage />} />
      <Route path="/decks" element={<div>スライド一覧</div>} />
    </Routes></BrowserRouter>);
    const title = await screen.findByDisplayValue("テスト");
    fireEvent.change(title, { target: { value: "編集中のタイトル" } });
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
    await screen.findByText("保存を再試行");

    act(() => window.history.back());
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(screen.getByDisplayValue("編集中のタイトル")).toBeInTheDocument();
    expect(screen.queryByText("スライド一覧")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("保存を再試行"));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText("保存済み")).toBeInTheDocument());
    await waitFor(() => expect(window.history.state?.__deckLeaveGuard).toBeUndefined());
    act(() => window.history.back());
    await screen.findByText("スライド一覧");
    expect(confirm).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it("未保存のままBackで離脱を選べる", async () => {
    vi.useRealTimers();
    mocks.deck = {
      id: "d-1", slug: "abc", ownerId: "u-1", title: "テスト",
      content: { slides: twoPages() }, createdAt: 0, updatedAt: 0,
    };
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(window, "alert").mockImplementation(() => {});
    window.history.replaceState({}, "", "/decks");
    window.history.pushState({}, "", "/decks/d-1/edit");
    render(<BrowserRouter><Routes>
      <Route path="/decks/d-1/edit" element={<DeckEditorPage />} />
      <Route path="/decks" element={<div>スライド一覧</div>} />
    </Routes></BrowserRouter>);
    fireEvent.change(await screen.findByDisplayValue("テスト"), { target: { value: "未保存" } });
    act(() => window.history.back());
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    await screen.findByText("スライド一覧");
    confirm.mockRestore();
  });
});

describe("ページの一覧", () => {
  it("枚数ぶんの番号が出る", async () => {
    draw(twoPages());
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.queryByText("3")).not.toBeInTheDocument();
  });

  it("ページを足すと増える", async () => {
    draw(twoPages());
    click("＋ ページ追加");
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("最後の1枚は消させない", async () => {
    draw([{ id: "s1", background: "#ffffff", elements: [] }]);
    // 中身の無いスライドを作らせないための歯止め
    expect(screen.getByTestId("DeleteOutlineIcon").closest("button")).toBeDisabled();
  });
});

describe("レイヤーと設定欄", () => {
  it("編集しているページの要素だけが並ぶ", async () => {
    draw(twoPages());
    expect(layers().getByText("ようこそ")).toBeInTheDocument();
    expect(layers().getByText("本文")).toBeInTheDocument();
  });

  it("別のページへ移ると、そのページの要素に入れ替わる", async () => {
    draw(twoPages());
    click("2");
    expect(layers().queryByText("ようこそ")).not.toBeInTheDocument();
    expect(layers().getByText("要素なし")).toBeInTheDocument();
  });

  it("何も選んでいなければ選び方の案内を出す", async () => {
    draw(twoPages());
    expect(screen.getByText(/要素を選ぶと編集できます/)).toBeInTheDocument();
  });

  it("選ぶとその要素の設定が出る", async () => {
    draw(twoPages());
    clickLayer("ようこそ");
    expect(screen.getByText("この要素を削除")).toBeInTheDocument();
    expect(
      screen.queryByText(/要素を選ぶと編集できます/),
    ).not.toBeInTheDocument();
  });

  it("グループの一員を選ぶと相方も一緒に選ばれる", async () => {
    draw(twoPages("g1"));
    clickLayer("ようこそ");
    expect(screen.getByText("2個を選択中")).toBeInTheDocument();
    expect(screen.getByText("2個を削除")).toBeInTheDocument();
  });
});

/**
 * 重なり順のボタンと中身の式の結線。
 *
 * ここは**間違えても画面がそれらしく描かれてしまう**所。「最前面」と「最背面」は
 * 同じ形の関数なので取り違えても型が通り、1段ずつの前後は向きを逆にしても通る。
 * どちらも「押したのに逆へ動く」という壊れ方をするので、**真ん中の要素**を
 * 動かして並びそのものを見る（端の要素だと逆へ動いても見分けが付かない）。
 */
describe("重なり順の結線", () => {
  it("「最前面」で選んだ要素が並びの末尾（手前）へ移る", async () => {
    draw(threeStacked());
    clickLayer("中");
    click("最前面");
    await settle();
    expect(savedOrder()).toEqual(["e1", "e3", "e2"]);
  });

  it("「最背面」で選んだ要素が並びの先頭（奥）へ移る", async () => {
    draw(threeStacked());
    clickLayer("中");
    click("最背面");
    await settle();
    expect(savedOrder()).toEqual(["e2", "e1", "e3"]);
  });

  it("「前面へ」は1つ手前の要素とだけ入れ替わる", async () => {
    draw(threeStacked());
    clickLayer("中");
    click("前面へ");
    await settle();
    expect(savedOrder()).toEqual(["e1", "e3", "e2"]);
  });

  it("「背面へ」は1つ奥の要素とだけ入れ替わる", async () => {
    draw(threeStacked());
    clickLayer("中");
    click("背面へ");
    await settle();
    expect(savedOrder()).toEqual(["e2", "e1", "e3"]);
  });

  it("一覧は手前が上に出る（並びと逆）", async () => {
    draw(threeStacked());
    const labels = layers()
      .getAllByText(/奥|中|手前/)
      .map((n) => n.textContent);
    expect(labels).toEqual(["手前", "中", "奥"]);
  });
});

describe("編集した結果", () => {
  it("failed save disables the public viewer until an explicit retry ACK", async () => {
    mocks.update.mockRejectedValue(new Error("offline"));
    draw(twoPages());
    const viewer = screen.getByRole("link", { name: "公開ビューア" });
    expect(viewer).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.change(screen.getByPlaceholderText("スライドのタイトル"), { target: { value: "changed" } });
    expect(viewer).toHaveAttribute("aria-disabled", "true");
    await settle();
    expect(screen.getByText(/保存失敗/)).toBeInTheDocument();
    expect(viewer).toHaveAttribute("aria-disabled", "true");
    mocks.update.mockResolvedValue({});
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "保存を再試行" })));
    expect(viewer).not.toHaveAttribute("aria-disabled", "true");
  });

  it("消した要素は一覧から消える", async () => {
    draw(twoPages());
    clickLayer("ようこそ");
    click("この要素を削除");
    expect(layers().queryByText("ようこそ")).not.toBeInTheDocument();
    expect(layers().getByText("本文")).toBeInTheDocument();
  });

  it("しばらくすると自動で保存される", async () => {
    draw(twoPages());
    clickLayer("ようこそ");
    click("この要素を削除");
    await settle();
    expect(mocks.update).toHaveBeenCalledTimes(1);
    const saved = mocks.update.mock.calls[0][0];
    expect(saved.content.slides[0].elements.map((e: { id: string }) => e.id)).toEqual(
      ["e2"],
    );
  });

  it("開いただけでは保存しない", async () => {
    draw(twoPages());
    await settle();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("Ctrl+Z で戻せる", async () => {
    draw(twoPages());
    clickLayer("ようこそ");
    click("この要素を削除");
    await settle();
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(layers().getByText("ようこそ")).toBeInTheDocument();
  });
});

/**
 * 戻す/やり直すは編集する場所の近く（キャンバス直上のツールバー）に置く。
 * スマホでは画面下の FAB が同じ役をするので、ツールバー側は md 以上だけ出す。
 */
describe("キャンバス上のツールバーの戻す/やり直す", () => {
  const toolbarButton = (label: string) => {
    const holder = screen.getByLabelText(label);
    // ツールバー（「複数選択」と同じ並び）の中にあること
    const toolbar = screen.getByText("複数選択").closest(".MuiStack-root") as HTMLElement;
    expect(toolbar).toContainElement(holder);
    return within(holder).getByRole("button");
  };

  it("上部バーには無く、ツールバーで履歴を戻し・やり直せる", async () => {
    draw(twoPages());
    const undo = toolbarButton("元に戻す (Ctrl/⌘+Z)");
    const redo = toolbarButton("やり直す (Ctrl/⌘+Shift+Z)");
    expect(screen.getByText("← 一覧").parentElement).not.toContainElement(undo);
    expect(undo).toBeDisabled();
    expect(redo).toBeDisabled();

    clickLayer("ようこそ");
    click("この要素を削除");
    await settle();
    expect(layers().queryByText("ようこそ")).not.toBeInTheDocument();

    fireEvent.click(undo);
    expect(layers().getByText("ようこそ")).toBeInTheDocument();
    expect(redo).not.toBeDisabled();

    fireEvent.click(redo);
    expect(layers().queryByText("ようこそ")).not.toBeInTheDocument();
  });
});

describe("チームのスライドと同時の保存 (docs/team-participation.md)", () => {
  const conflict = () => new ApiError(409, {
    error: "deck_conflict", revision: 4, updatedAt: Date.now() - 120000, lastSavedBy: { id: "u-2", name: "ゆい" },
  });

  it("読み込んだ版を添えて保存し、保存できた版を次の保存に使う", async () => {
    mocks.update.mockResolvedValueOnce({ revision: 3, updatedAt: Date.now(), lastSavedBy: null }).mockResolvedValue({ revision: 4, updatedAt: Date.now() });
    draw(twoPages(), { revision: 2 });
    fireEvent.change(screen.getByPlaceholderText("スライドのタイトル"), { target: { value: "1回目" } });
    await settle();
    fireEvent.change(screen.getByPlaceholderText("スライドのタイトル"), { target: { value: "2回目" } });
    await settle();
    expect(mocks.update.mock.calls.map((c) => c[0].baseRevision)).toEqual([2, 3]);
  });

  it("ほかの人が保存していたら（409）自動保存を止め、誰がいつ保存したかを出す。最新を読み込める", async () => {
    mocks.update.mockRejectedValue(conflict());
    draw(twoPages(), { revision: 2, team: { entryId: "t", eventId: "e", name: "赤チーム" } });
    expect(screen.getByText("チーム: 赤チーム")).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("スライドのタイトル"), { target: { value: "わたしの変更" } });
    await settle();
    expect(screen.getByText(/ほかのメンバーが保存しました（ゆいさん・2分前）/)).toBeInTheDocument();
    // 再試行のボタンは出さない（押すと同じ 409 になるだけ）。打ち続けても保存を投げない
    expect(screen.queryByRole("button", { name: "保存を再試行" })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("スライドのタイトル"), { target: { value: "さらに変更" } });
    await settle();
    expect(mocks.update).toHaveBeenCalledTimes(1);
    // 最新を読み込むと、その中身と版に置き換わり、警告が消える
    mocks.latest = { id: "d-1", slug: "abc", ownerId: "u-1", title: "ゆいの版", content: { slides: threeStacked() }, createdAt: 0, updatedAt: Date.now(), revision: 4 };
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "最新を読み込む" })));
    expect(screen.getByPlaceholderText("スライドのタイトル")).toHaveValue("ゆいの版");
    expect(screen.queryByText(/ほかのメンバーが保存しました/)).toBeNull();
    mocks.update.mockReset().mockResolvedValue({ revision: 5, updatedAt: Date.now() });
    fireEvent.change(screen.getByPlaceholderText("スライドのタイトル"), { target: { value: "続き" } });
    await settle();
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ title: "続き", baseRevision: 4 }));
  });

  it("チームのスライドでは「最後に保存: ○○さん」を出す。個人のデッキでは出さない", () => {
    draw(twoPages(), { team: { entryId: "t", eventId: "e", name: "赤チーム" }, lastSavedBy: { id: "u-2", name: "ゆい" }, updatedAt: Date.now() });
    expect(screen.getByText(/最後に保存: ゆいさん/)).toBeInTheDocument();
  });

  it("個人のデッキでは「最後に保存」もチームの札も出さない", () => {
    draw(twoPages(), { lastSavedBy: { id: "u-1", name: "わたし" }, updatedAt: Date.now() });
    expect(screen.queryByText(/最後に保存/)).toBeNull();
    expect(screen.queryByText(/チーム:/)).toBeNull();
  });
});

/**
 * 並びの位置キー pos (docs/team-deck-live-sync.md §5.2)。
 * 同期の有無に関係なく、どの編集の経路でも pos を最新に保ち、保存する配列は pos の順に並ぶ。
 */
describe("並びの位置キー（pos）", () => {
  type Saved = { content: { slides: { id: string; pos?: string; elements: { id: string; pos?: string }[] }[] } };
  const lastSaved = (): Saved => mocks.update.mock.calls[mocks.update.mock.calls.length - 1][0];
  const ascending = (keys: (string | undefined)[]) =>
    keys.every((k, i) => typeof k === "string" && /^[0-9A-Za-z]{1,32}$/.test(k) && (i === 0 || keys[i - 1]! < k));
  // 保存できた応答（続けて保存させるため）
  beforeEach(() => mocks.update.mockResolvedValue({ revision: 1 }));

  it("pos の無い既存のデッキでも、最初の保存でページと要素に pos が付き、配列の順に増える", async () => {
    draw(threeStacked());
    clickLayer("中");
    click("最前面");
    await settle();
    const saved = lastSaved();
    expect(saved.content.slides[0].elements.map((e) => e.id)).toEqual(["e1", "e3", "e2"]);
    expect(ascending(saved.content.slides.map((s) => s.pos))).toBe(true);
    expect(ascending(saved.content.slides[0].elements.map((e) => e.pos))).toBe(true);
  });

  it("続けて並べ替えても、前に動かした要素の pos は保存のたびに変わらない（編集のたびに pos を合わせる）", async () => {
    const stacked = threeStacked();
    stacked[0].elements = stacked[0].elements.map((e, i) => ({ ...e, pos: ["c", "m", "t"][i] }));
    draw(stacked);
    clickLayer("中");
    click("最前面");
    await settle();
    const first = new Map(lastSaved().content.slides[0].elements.map((e) => [e.id, e.pos]));
    clickLayer("奥");
    click("最前面");
    await settle();
    const els = lastSaved().content.slides[0].elements;
    expect(els.map((e) => e.id)).toEqual(["e3", "e2", "e1"]);
    expect(els.find((e) => e.id === "e2")!.pos).toBe(first.get("e2"));
    expect(els.find((e) => e.id === "e3")!.pos).toBe("t");
    expect(ascending(els.map((e) => e.pos))).toBe(true);
  });

  it("pos を知らない古い画面が並べ替えた中身（pos が配列の順で増えていない）は、配列の順で開き、その順で保存する", async () => {
    // 古い画面で「下」を最背面へ動かした: 配列は [下, 上] だが pos は動かす前のまま（下が後ろ）
    draw([{ id: "s1", background: "#ffffff", pos: "m", elements: [text("e1", "下", undefined), text("e2", "上", undefined)].map((e, i) => ({ ...e, pos: ["t", "c"][i] })) }]);
    // 一覧は手前が上: 配列の末尾の「上」が上に出る
    expect(layers().getAllByText(/上|下/).map((n) => n.textContent)).toEqual(["上", "下"]);
    clickLayer("上");
    click("背面へ");
    await settle();
    const els = lastSaved().content.slides[0].elements;
    expect(els.map((e) => e.id)).toEqual(["e2", "e1"]);
    expect(ascending(els.map((e) => e.pos))).toBe(true);
  });

  it("ページの追加・複製・並べ替えでも、ページの pos が配列の順に増え、写しは新しい pos を持つ", async () => {
    draw(twoPages());
    fireEvent.click(screen.getByRole("button", { name: "＋ ページ追加" }));
    fireEvent.click(screen.getByRole("button", { name: "複製" }));
    fireEvent.click(screen.getByRole("button", { name: "上へ" }));
    await settle();
    const slides = lastSaved().content.slides;
    expect(slides).toHaveLength(4);
    expect(ascending(slides.map((s) => s.pos))).toBe(true);
    expect(new Set(slides.map((s) => s.pos)).size).toBe(4);
    const elementKeys = slides.flatMap((s) => s.elements.map((e) => e.pos));
    expect(elementKeys.every((k) => typeof k === "string")).toBe(true);
  });
});
