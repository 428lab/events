import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrConnectSession } from "../lib/nostrConnect.js";
import type { LoginEventSigner } from "../lib/nostr.js";

/**
 * 署名アプリでつなぐシート (D-NOSTR-SIGNER)。
 * リレーとのやりとり（waitForConnect / requestSignEvent）だけ差し替え、
 * URI の組み立てと「覚えておく接続」は本物を使う。
 */
const waitForConnect = vi.fn();
const requestSignEvent = vi.fn();
const connectBunker = vi.fn();
vi.mock("../lib/nostrConnect.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../lib/nostrConnect.js")>();
  return {
    ...real,
    waitForConnect: (...a: unknown[]) => waitForConnect(...a),
    requestSignEvent: (...a: unknown[]) => requestSignEvent(...a),
    connectBunker: (...a: unknown[]) => connectBunker(...a),
  };
});

const startNostrSignerLogin = vi.fn();
vi.mock("../lib/nostrSignerLogin.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../lib/nostrSignerLogin.js")>();
  return {
    ...real,
    startNostrSignerLogin: (...a: unknown[]) => startNostrSignerLogin(...a),
  };
});

const { NostrConnectSheet } = await import("./NostrConnectSheet.js");
const { NostrConnectError, loadSavedSession, saveSession } = await import(
  "../lib/nostrConnect.js"
);

const SESSION: NostrConnectSession = {
  clientSecretKey: "11".repeat(32),
  remotePubkey: "ab".repeat(32),
  relays: ["wss://x.kojira.io", "wss://r.kojira.io"],
};
const SIGNED = { id: "e", pubkey: "ab".repeat(32), kind: 22242 };

/** 呼ばれた AbortSignal で止まる、終わらない待ち */
function pendingUntilAbort(opts: { signal?: AbortSignal }) {
  return new Promise((_, reject) => {
    opts.signal?.addEventListener("abort", () =>
      reject(new NostrConnectError("aborted")),
    );
  });
}

function renderSheet() {
  const props = {
    title: "署名アプリでログイン",
    intent: "login" as const,
    submit: vi.fn(async (sign: LoginEventSigner) => {
      await sign({ kind: 22242, created_at: 0, tags: [], content: "" });
    }),
    onDone: vi.fn(),
    onFailed: vi.fn(),
    onClose: vi.fn(),
  };
  render(<NostrConnectSheet {...props} />);
  return props;
}

function setCoarse(coarse: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn().mockReturnValue({ matches: coarse }),
  });
}

beforeEach(() => {
  localStorage.clear();
  waitForConnect.mockReset();
  requestSignEvent.mockReset();
  connectBunker.mockReset();
  startNostrSignerLogin.mockReset();
  setCoarse(true);
  setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)");
});

function setUserAgent(ua: string) {
  Object.defineProperty(window.navigator, "userAgent", {
    configurable: true,
    value: ua,
  });
}

const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36";

describe("NostrConnectSheet", () => {
  it("スマホでは「Amber で開く」が nostrconnect:// のリンクになり、承認後に署名して終わる", async () => {
    let accept: (s: NostrConnectSession) => void = () => {};
    waitForConnect.mockImplementation(
      () => new Promise<NostrConnectSession>((r) => (accept = r)),
    );
    requestSignEvent.mockResolvedValue(SIGNED);
    const props = renderSheet();

    const open = await screen.findByRole("link", { name: "Amber で開く" });
    expect(open.getAttribute("href")).toMatch(/^nostrconnect:\/\//);
    expect(screen.getByRole("img", { name: "署名アプリでつなぐための QR コード" })).toBeInTheDocument();
    expect(screen.getByText("署名アプリで承認したら、このページに戻ってください。")).toBeInTheDocument();

    await act(async () => accept(SESSION));
    await waitFor(() => expect(props.onDone).toHaveBeenCalled());
    expect(requestSignEvent).toHaveBeenCalledWith(
      SESSION,
      expect.objectContaining({ kind: 22242 }),
      expect.anything(),
    );
    // 次のログインのために接続を覚える
    expect(loadSavedSession()).toEqual(SESSION);
  });

  it("PC では QR を主に出し、読み取りの説明を出す", async () => {
    setCoarse(false);
    waitForConnect.mockImplementation((_req, opts) => pendingUntilAbort(opts));
    renderSheet();
    expect(
      await screen.findByText("スマホの署名アプリ（Amber など）でこの QR を読み取ってください。"),
    ).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "署名アプリでつなぐための QR コード" })).toBeInTheDocument();
  });

  it("キャンセルで閉じる", async () => {
    waitForConnect.mockImplementation((_req, opts) => pendingUntilAbort(opts));
    const props = renderSheet();
    await screen.findByRole("link", { name: "Amber で開く" });
    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
    expect(props.onClose).toHaveBeenCalled();
  });

  it("閉じる（アンマウント）と待ちが止まる", async () => {
    let signal: AbortSignal | undefined;
    waitForConnect.mockImplementation((_req, opts) => {
      signal = opts.signal;
      return pendingUntilAbort(opts);
    });
    const { unmount } = render(
      <NostrConnectSheet
        title="t"
        intent="login"
        submit={vi.fn()}
        onDone={vi.fn()}
        onFailed={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    await screen.findByRole("link", { name: "Amber で開く" });
    unmount();
    expect(signal?.aborted).toBe(true);
  });

  it("時間切れの表示と、「もう一度」で URI を作り直す", async () => {
    waitForConnect.mockRejectedValueOnce(new NostrConnectError("timeout"));
    renderSheet();
    expect(
      await screen.findByText("署名アプリからの応答がありませんでした。もう一度お試しください。"),
    ).toBeInTheDocument();
    const firstUri = waitForConnect.mock.calls[0][0].uri as string;

    waitForConnect.mockImplementation((_req, opts) => pendingUntilAbort(opts));
    fireEvent.click(screen.getByRole("button", { name: "もう一度" }));
    const open = await screen.findByRole("link", { name: "Amber で開く" });
    expect(open.getAttribute("href")).not.toBe(firstUri);
    expect(waitForConnect.mock.calls[1][0].uri).not.toBe(firstUri);
  });

  it("署名アプリが断ったら、その旨を出す", async () => {
    waitForConnect.mockResolvedValue(SESSION);
    requestSignEvent.mockRejectedValue(new NostrConnectError("rejected"));
    const props = renderSheet();
    expect(await screen.findByText("署名アプリで署名が断られました。")).toBeInTheDocument();
    expect(props.onDone).not.toHaveBeenCalled();
    expect(loadSavedSession()).toBeNull();
  });

  it("bunker:// の URI を貼ってつなぎ、ログインの署名をして接続を覚える。形の違う URI はつながずに知らせる", async () => {
    waitForConnect.mockImplementation((_req, opts) => pendingUntilAbort(opts));
    const BUNKER_SESSION = { ...SESSION, remotePubkey: "cd".repeat(32), relays: ["wss://bunker.example"] };
    connectBunker.mockResolvedValue(BUNKER_SESSION);
    requestSignEvent.mockResolvedValue(SIGNED);
    const props = renderSheet();
    fireEvent.click(await screen.findByRole("button", { name: "bunker:// の URI でつなぐ" }));
    const input = screen.getByLabelText("bunker の URI");

    fireEvent.change(input, { target: { value: `bunker://${"cd".repeat(32)}?relay=ws://bunker.example` } });
    fireEvent.click(screen.getByRole("button", { name: "つなぐ" }));
    expect(await screen.findByText(/bunker:\/\/ の URI として読めませんでした/)).toBeInTheDocument();
    expect(connectBunker).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: `bunker://${"cd".repeat(32)}?relay=wss://bunker.example&secret=s1` } });
    fireEvent.click(screen.getByRole("button", { name: "つなぐ" }));
    await waitFor(() => expect(props.onDone).toHaveBeenCalled());
    expect(connectBunker).toHaveBeenCalledWith(
      { remotePubkey: "cd".repeat(32), relays: ["wss://bunker.example"], secret: "s1" },
      expect.anything(),
    );
    expect(requestSignEvent).toHaveBeenCalledWith(BUNKER_SESSION, expect.objectContaining({ kind: 22242 }), expect.anything());
    expect(loadSavedSession()).toEqual(BUNKER_SESSION);
  });

  it("bunker が断ったらその旨を出し、「もう一度」で QR と URI の入力に戻る", async () => {
    waitForConnect.mockImplementation((_req, opts) => pendingUntilAbort(opts));
    connectBunker.mockRejectedValue(new NostrConnectError("rejected"));
    renderSheet();
    fireEvent.click(await screen.findByRole("button", { name: "bunker:// の URI でつなぐ" }));
    fireEvent.change(screen.getByLabelText("bunker の URI"), { target: { value: `bunker://${"cd".repeat(32)}?relay=wss://bunker.example` } });
    fireEvent.click(screen.getByRole("button", { name: "つなぐ" }));
    expect(await screen.findByText("署名アプリで署名が断られました。")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "もう一度" }));
    expect(await screen.findByLabelText("bunker の URI")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "署名アプリでつなぐための QR コード" })).toBeInTheDocument();
  });

  it("サーバーで弾かれたなど、署名アプリ以外の失敗は呼び出し元に返す", async () => {
    waitForConnect.mockResolvedValue(SESSION);
    requestSignEvent.mockResolvedValue(SIGNED);
    const props = {
      title: "t",
      intent: "login" as const,
      submit: vi.fn(async (sign: LoginEventSigner) => {
        await sign({ kind: 22242, created_at: 0, tags: [], content: "" });
        throw new Error("server");
      }),
      onDone: vi.fn(),
      onFailed: vi.fn(),
      onClose: vi.fn(),
    };
    render(<NostrConnectSheet {...props} />);
    await waitFor(() => expect(props.onFailed).toHaveBeenCalled());
    expect(props.onDone).not.toHaveBeenCalled();
  });

  describe("前回の接続を覚えているとき", () => {
    it("開いただけでは何も頼まず、選ばせる", async () => {
      saveSession(SESSION);
      renderSheet();

      expect(
        await screen.findByRole("button", { name: "前回の署名アプリでログイン" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "別の署名アプリでつなぐ" })).toBeInTheDocument();
      expect(requestSignEvent).not.toHaveBeenCalled();
      expect(waitForConnect).not.toHaveBeenCalled();
      // Android 以外では Amber（NIP-55）は出さない
      expect(screen.queryByRole("button", { name: "Amber でログイン" })).toBeNull();
      expect(loadSavedSession()).toEqual(SESSION);
    });

    it("「前回の署名アプリでログイン」を押すと、つなぎ直さずに覚えた署名アプリへ署名を頼む", async () => {
      saveSession(SESSION);
      let approve: (v: unknown) => void = () => {};
      requestSignEvent.mockImplementation(() => new Promise((r) => (approve = r)));
      const props = renderSheet();

      fireEvent.click(await screen.findByRole("button", { name: "前回の署名アプリでログイン" }));
      expect(
        await screen.findByText("前回つないだ署名アプリで署名を待っています…"),
      ).toBeInTheDocument();
      expect(
        screen.getByText("Amber などの署名アプリで承認してください（通知から開けます）。"),
      ).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Amber で開く" })).toBeNull();
      expect(waitForConnect).not.toHaveBeenCalled();

      await act(async () => approve(SIGNED));
      await waitFor(() => expect(props.onDone).toHaveBeenCalled());
      expect(requestSignEvent.mock.calls[0][0]).toEqual(SESSION);
      expect(loadSavedSession()).toEqual(SESSION);
    });

    it("連携のシートでは「前回の署名アプリで連携」になる", async () => {
      saveSession(SESSION);
      render(
        <NostrConnectSheet
          title="t"
          intent="link"
          submit={vi.fn()}
          onDone={vi.fn()}
          onFailed={vi.fn()}
          onClose={vi.fn()}
        />,
      );
      expect(
        await screen.findByRole("button", { name: "前回の署名アプリで連携" }),
      ).toBeInTheDocument();
      expect(requestSignEvent).not.toHaveBeenCalled();
    });

    it("応答が無ければ、覚えた接続を消して nostrconnect:// でつなぎ直す画面にする", async () => {
      saveSession(SESSION);
      requestSignEvent.mockRejectedValueOnce(new NostrConnectError("timeout"));
      waitForConnect.mockImplementation((_req, opts) => pendingUntilAbort(opts));
      renderSheet();

      fireEvent.click(await screen.findByRole("button", { name: "前回の署名アプリでログイン" }));
      const open = await screen.findByRole("link", { name: "Amber で開く" });
      expect(open.getAttribute("href")).toMatch(/^nostrconnect:\/\//);
      expect(loadSavedSession()).toBeNull();
      expect(waitForConnect).toHaveBeenCalledTimes(1);
    });

    it("選ぶ画面の「別の署名アプリでつなぐ」で覚えた接続を消して、つなぎ直す", async () => {
      saveSession(SESSION);
      waitForConnect.mockImplementation((_req, opts) => pendingUntilAbort(opts));
      renderSheet();

      fireEvent.click(await screen.findByRole("button", { name: "別の署名アプリでつなぐ" }));
      expect(await screen.findByRole("link", { name: "Amber で開く" })).toBeInTheDocument();
      expect(loadSavedSession()).toBeNull();
      expect(requestSignEvent).not.toHaveBeenCalled();
      expect(waitForConnect).toHaveBeenCalledTimes(1);
    });

    it("署名を待っている間の「別の署名アプリでつなぐ」は、待ちを止めて覚えた接続を消す", async () => {
      saveSession(SESSION);
      let signal: AbortSignal | undefined;
      requestSignEvent.mockImplementation((_s, _t, opts) => {
        signal = opts.signal;
        return pendingUntilAbort(opts);
      });
      waitForConnect.mockImplementation((_req, opts) => pendingUntilAbort(opts));
      renderSheet();

      fireEvent.click(await screen.findByRole("button", { name: "前回の署名アプリでログイン" }));
      await screen.findByText("前回つないだ署名アプリで署名を待っています…");
      fireEvent.click(screen.getByRole("button", { name: "別の署名アプリでつなぐ" }));
      expect(await screen.findByRole("link", { name: "Amber で開く" })).toBeInTheDocument();
      expect(signal?.aborted).toBe(true);
      expect(loadSavedSession()).toBeNull();
    });

    it("Android では選ぶ画面に「Amber でログイン」も出し、押すと NIP-55 で呼ぶ（覚えた接続には頼まない）", async () => {
      setUserAgent(ANDROID_UA);
      saveSession(SESSION);
      renderSheet();

      const saved = await screen.findByRole("button", { name: "前回の署名アプリでログイン" });
      const amber = screen.getByRole("button", { name: "Amber でログイン" });
      const another = screen.getByRole("button", { name: "別の署名アプリでつなぐ" });
      expect(saved.compareDocumentPosition(amber) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(amber.compareDocumentPosition(another) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      startNostrSignerLogin.mockReturnValue(new Promise(() => {}));
      fireEvent.click(amber);
      expect(startNostrSignerLogin).toHaveBeenCalledWith("login");
      expect(requestSignEvent).not.toHaveBeenCalled();
      expect(waitForConnect).not.toHaveBeenCalled();
    });

    it("選ぶ画面のキャンセルで閉じる", async () => {
      saveSession(SESSION);
      const props = renderSheet();
      await screen.findByRole("button", { name: "前回の署名アプリでログイン" });
      fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
      expect(props.onClose).toHaveBeenCalled();
    });
  });

  describe("Android の Amber を直接呼ぶ（NIP-55）", () => {
    it("Android では「Amber でログイン」をいちばん上に出し、nostrconnect は「ほかの署名アプリ」になる", async () => {
      setUserAgent(ANDROID_UA);
      waitForConnect.mockImplementation((_req, opts) => pendingUntilAbort(opts));
      renderSheet();

      const amber = await screen.findByRole("button", { name: "Amber でログイン" });
      const other = screen.getByRole("link", { name: "ほかの署名アプリ（Nostr Connect）" });
      expect(other.getAttribute("href")).toMatch(/^nostrconnect:\/\//);
      expect(
        amber.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(screen.queryByRole("link", { name: "Amber で開く" })).toBeNull();

      startNostrSignerLogin.mockReturnValue(new Promise(() => {}));
      fireEvent.click(amber);
      expect(startNostrSignerLogin).toHaveBeenCalledWith("login");
    });

    it("連携のシートでは「Amber で連携」になり、連携として呼ぶ", async () => {
      setUserAgent(ANDROID_UA);
      waitForConnect.mockImplementation((_req, opts) => pendingUntilAbort(opts));
      render(
        <NostrConnectSheet
          title="t"
          intent="link"
          submit={vi.fn()}
          onDone={vi.fn()}
          onFailed={vi.fn()}
          onClose={vi.fn()}
        />,
      );
      startNostrSignerLogin.mockReturnValue(new Promise(() => {}));
      fireEvent.click(await screen.findByRole("button", { name: "Amber で連携" }));
      expect(startNostrSignerLogin).toHaveBeenCalledWith("link");
    });

    it("お題が取れないなど Amber に移れなかったら、その旨を出して押し直せる", async () => {
      setUserAgent(ANDROID_UA);
      waitForConnect.mockImplementation((_req, opts) => pendingUntilAbort(opts));
      startNostrSignerLogin.mockRejectedValue(new Error("network"));
      renderSheet();

      fireEvent.click(await screen.findByRole("button", { name: "Amber でログイン" }));
      expect(
        await screen.findByText("Amber を開けませんでした。もう一度お試しください。"),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Amber でログイン" })).not.toBeDisabled();
    });

    it("Android 以外では出さない", async () => {
      waitForConnect.mockImplementation((_req, opts) => pendingUntilAbort(opts));
      renderSheet();
      await screen.findByRole("link", { name: "Amber で開く" });
      expect(screen.queryByRole("button", { name: "Amber でログイン" })).toBeNull();
    });
  });
});
