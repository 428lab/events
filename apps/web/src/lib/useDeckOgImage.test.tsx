import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { deckOgSlideKey, type DeckContent } from "@eventer/shared";
import { DECK_OG_DEBOUNCE_MS, useDeckOgImage } from "./useDeckOgImage.js";

/**
 * スライドの OG 画像の作り直し（docs/slide-editor.md「共有リンクと OG 画像」）。
 * 保存済みの1枚目がサーバーの記録と違うときだけ、少し待ってから作って上げる。
 * 描く中身（canvas）は jsdom では確かめられないので、ここでは「いつ上げるか」だけを押さえる。
 */
const mocks = vi.hoisted(() => ({ generate: vi.fn(), upload: vi.fn() }));
vi.mock("./deckOgImage.js", () => ({ generateDeckOgPng: mocks.generate, uploadDeckOgImage: mocks.upload }));

const slide = (t: string) => ({ id: "s1", background: "#ffffff", elements: [{ id: "e1", type: "text" as const, x: 0, y: 0, w: 100, h: 50, rotation: 0, text: t }] });
const content = (first: string): DeckContent => ({ slides: [slide(first), { id: "s2", background: "#000000", elements: [] }] });

type Props = Parameters<typeof useDeckOgImage>[0];
function Probe(p: Props) {
  useDeckOgImage(p);
  return null;
}
const base = (over: Partial<Props> = {}): Props => ({
  deckId: "d-1", enabled: true, saved: true, content: content("表紙"), ogImageVersion: null, ogImageSlide: null, ...over,
});

beforeEach(() => {
  vi.useFakeTimers();
  mocks.generate.mockResolvedValue(new Blob(["png"], { type: "image/png" }));
  mocks.upload.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});
const flush = async () => {
  await act(async () => {
    vi.advanceTimersByTime(DECK_OG_DEBOUNCE_MS);
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe("OG 画像の作り直し", () => {
  it("OG 画像がまだ無いデッキは、保存済みなら少し待って作って上げる", async () => {
    render(<Probe {...base()} />);
    expect(mocks.upload).not.toHaveBeenCalled();
    await flush();
    expect(mocks.generate).toHaveBeenCalledTimes(1);
    expect(mocks.upload).toHaveBeenCalledWith("d-1", expect.any(Blob));
  });

  it("サーバーの記録と1枚目が同じなら作らない。2枚目だけ変えても作らない", async () => {
    const c = content("表紙");
    const view = render(<Probe {...base({ content: c, ogImageVersion: 5, ogImageSlide: deckOgSlideKey(c) })} />);
    await flush();
    const changed = { slides: [c.slides[0]!, { id: "s2", background: "#ff0000", elements: [] }] };
    view.rerender(<Probe {...base({ content: changed, ogImageVersion: 5, ogImageSlide: deckOgSlideKey(c) })} />);
    await flush();
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it("1枚目を変えて保存したら作り直す。未保存のあいだは待つ", async () => {
    const c = content("表紙");
    const view = render(<Probe {...base({ content: c, ogImageVersion: 5, ogImageSlide: deckOgSlideKey(c) })} />);
    view.rerender(<Probe {...base({ content: content("新しい表紙"), saved: false, ogImageVersion: 5, ogImageSlide: deckOgSlideKey(c) })} />);
    await flush();
    expect(mocks.upload).not.toHaveBeenCalled();
    view.rerender(<Probe {...base({ content: content("新しい表紙"), saved: true, ogImageVersion: 5, ogImageSlide: deckOgSlideKey(c) })} />);
    await flush();
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    // 上げたあとは、同じ1枚目では上げ直さない
    view.rerender(<Probe {...base({ content: content("新しい表紙"), saved: true, ogImageVersion: 5, ogImageSlide: deckOgSlideKey(c) })} />);
    await flush();
    expect(mocks.upload).toHaveBeenCalledTimes(1);
  });
});
