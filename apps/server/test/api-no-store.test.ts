import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

/** API の応答は指定が無ければ保存させない（iPhone のホーム画面アプリがログイン状態を覚えたまま出していた。
 * オーナー 2026-12-10）。画像など自分で Cache-Control を付けるルートは上書きしない */
const BASE = "https://example.com";

describe("API の Cache-Control の既定", () => {
  it("/api/auth/me（未ログイン）と /api/auth/providers は private, no-store", async () => {
    for (const path of ["/api/auth/me", "/api/auth/providers"]) {
      const res = await SELF.fetch(`${BASE}${path}`);
      expect(res.headers.get("cache-control"), path).toBe("private, no-store");
    }
  });

  it("ログアウトの応答も保存させない", async () => {
    const res = await SELF.fetch(`${BASE}/api/auth/logout`, { method: "POST", headers: { origin: BASE } });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

});
