import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ShareButton } from "./ShareButton.js";

/** 共有リンクのコピー（スライドの編集画面・ビューア・一覧。オーナー依頼 2026-11-29） */
describe("ShareButton", () => {
  it("label を渡すと文字のボタンになり、押すと渡した URL をコピーする", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<ShareButton title="t" url="https://example.com/d/abc123" label="共有リンクをコピー" />);
    fireEvent.click(screen.getByRole("button", { name: /共有リンクをコピー/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://example.com/d/abc123"));
  });
});
