import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AppOperatorsPayload } from "@eventer/shared";

/** アプリの運用者（docs/app-operators.md）。設定ファイルの運用者は外せない、追加・削除は API を呼ぶ */
const { getMock, postMock, delMock } = vi.hoisted(() => ({ getMock: vi.fn(), postMock: vi.fn(), delMock: vi.fn() }));
vi.mock("../api/client.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client.js")>();
  return { ...actual, api: { ...actual.api, get: getMock, post: postMock, del: delMock } };
});
const { AppOperatorsCard } = await import("./AppOperatorsCard.js");

const user = (id: string, name: string) => ({ id, username: id, name, avatarUrl: null });
const payload = (extra = true): AppOperatorsPayload => ({
  operators: [
    { user: user("kojira", "kojira"), source: "config", addedBy: null, createdAt: null },
    ...(extra ? [{ user: user("shino", "Shino"), source: "added" as const, addedBy: user("kojira", "kojira"), createdAt: 1_790_000_000_000 }] : []),
  ],
});

const cand = (id: string, name: string, isAdmin = false) => ({ id, username: id, name, avatarUrl: `https://img.example/${id}.png`, isAdmin });
beforeEach(() => {
  getMock.mockReset().mockImplementation(async (path: string) =>
    path.startsWith("/admin/operators/candidates")
      ? { candidates: [cand("shino3", "Shino3"), cand("kojira", "kojira", true)] }
      : payload());
  postMock.mockReset();
  delMock.mockReset();
});

function draw() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><AppOperatorsCard /></QueryClientProvider>);
}

describe("AppOperatorsCard", () => {
  it("一覧を出し、設定ファイルの運用者には外すボタンを出さない", async () => {
    draw();
    const list = await screen.findByTestId("app-operators");
    expect(getMock).toHaveBeenCalledWith("/admin/operators");
    expect(within(list).getByText("設定ファイル")).toBeInTheDocument();
    expect(within(list).getByText("追加")).toBeInTheDocument();
    expect(within(list).getAllByRole("button", { name: "外す" })).toHaveLength(1);
  });

  it("ハンドルで追加し、外すときは確認してから API を呼ぶ", async () => {
    postMock.mockResolvedValue(payload());
    delMock.mockResolvedValue(payload(false));
    draw();
    await screen.findByTestId("app-operators");
    fireEvent.change(screen.getByLabelText("追加するユーザー（名前かハンドルで検索）"), { target: { value: "@shino" } });
    fireEvent.click(screen.getByRole("button", { name: "運用者に追加" }));
    await waitFor(() => expect(postMock).toHaveBeenCalledWith("/admin/operators", { username: "shino" }));
    expect(await screen.findByText("Shino さんを運用者に追加しました。")).toBeInTheDocument();

    vi.spyOn(window, "confirm").mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole("button", { name: "外す" }));
    expect(delMock).not.toHaveBeenCalled();
    vi.spyOn(window, "confirm").mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole("button", { name: "外す" }));
    await waitFor(() => expect(delMock).toHaveBeenCalledWith("/admin/operators/shino"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "外す" })).not.toBeInTheDocument());
  });

  it("打つと候補をサーバーに問い合わせ、アイコン付きで出す。すでに運用者の人は選べない。選ぶとそのハンドルで追加する", async () => {
    postMock.mockResolvedValue(payload());
    draw();
    await screen.findByTestId("app-operators");
    const input = screen.getByLabelText("追加するユーザー（名前かハンドルで検索）");
    fireEvent.change(input, { target: { value: "shi" } });
    const option = await screen.findByRole("option", { name: /Shino3/ });
    expect(getMock).toHaveBeenCalledWith("/admin/operators/candidates?q=shi");
    expect(option.querySelector("img")?.getAttribute("src")).toBe("https://img.example/shino3.png");
    expect(screen.getByRole("option", { name: /運用者です/ })).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(option);
    fireEvent.click(screen.getByRole("button", { name: "運用者に追加" }));
    await waitFor(() => expect(postMock).toHaveBeenCalledWith("/admin/operators", { username: "shino3" }));
  });
});
