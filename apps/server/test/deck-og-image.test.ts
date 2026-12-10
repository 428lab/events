import { SELF, env } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import { deckOgSlideKey, type DeckContent } from "@eventer/shared";

/** スライドの共有リンクと OG 画像（docs/slide-editor.md「共有リンクと OG 画像」。オーナー依頼 2026-11-29） */
const BASE = "https://example.com";
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);

async function user() {
  const id = crypto.randomUUID(), sid = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO user (id, discord_id, username, created_at) VALUES (?, ?, 'test', ?)").bind(id, `test:${id}`, Date.now()).run();
  await env.DB.prepare("INSERT INTO session (id, user_id, expires_at) VALUES (?, ?, ?)").bind(sid, id, Date.now() + 86400000).run();
  return { id, cookie: `eventer_session=${sid}` };
}
const slides: DeckContent["slides"] = [
  { id: "s1", background: "#FFFFFF", elements: [{ id: "e1", type: "text", x: 40, y: 40, w: 600, h: 80, rotation: 0, text: "表紙", fontSize: 40, color: "#111111" }] },
  { id: "s2", background: "#000000", elements: [] },
];
async function deck(ownerId: string, title = "共有テスト") {
  const id = crypto.randomUUID(), slug = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
  await env.DB.prepare("INSERT INTO deck (id, slug, owner_id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1)")
    .bind(id, slug, ownerId, title, JSON.stringify({ slides })).run();
  return { id, slug };
}
const putOg = (deckId: string, cookie: string, body: BodyInit = PNG, type = "image/png") =>
  SELF.fetch(`${BASE}/api/decks/${deckId}/og-image`, { method: "PUT", headers: { cookie, origin: BASE, "content-type": type }, body });
const row = (id: string) => env.DB.prepare("SELECT og_image_version, og_image_slide FROM deck WHERE id = ?").bind(id).first<{ og_image_version: number | null; og_image_slide: string | null }>();
const ogImageOf = (html: string) => html.match(/<meta property="og:image" content="([^"]*)"/)?.[1];

describe("スライドの OG 画像", () => {
  it("持ち主が上げると、/d/:slug の HTML がその画像を og:image に出す（無いうちは既定画像）", async () => {
    const u = await user();
    const d = await deck(u.id, "Nostrの可能性");
    const before = await (await SELF.fetch(`${BASE}/d/${d.slug}`)).text();
    expect(ogImageOf(before)).toMatch(/\/og-default\.png$/);
    expect(before).toContain('<meta property="og:title" content="Nostrの可能性" />');

    const res = await putOg(d.id, u.cookie);
    expect(res.status).toBe(200);
    const { version } = await res.json<{ version: number }>();
    const r = await row(d.id);
    expect(r!.og_image_version).toBe(version);
    // どの1枚目から作ったか（編集画面が作り直しを決める目印）は、保存済みの中身からサーバーが記録する
    expect(r!.og_image_slide).toBe(deckOgSlideKey({ slides }));

    const html = await (await SELF.fetch(`${BASE}/d/${d.slug}`)).text();
    expect(ogImageOf(html)).toMatch(new RegExp(`/api/decks/${d.id}/og-image\\?v=${version}$`));
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
    // 既定の OG は残さない（重複しない）
    expect(html.match(/property="og:image"/g)).toHaveLength(1);

    const img = await SELF.fetch(`${BASE}/api/decks/${d.id}/og-image?v=${version}`);
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");
    // API の既定（private, no-store）で上書きされず、ルートが付けた長期キャッシュのまま
    expect(img.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(new Uint8Array(await img.arrayBuffer()).slice(0, 8)).toEqual(PNG.slice(0, 8));
  });

  it("編集できない人は上げられない。PNG 以外は断る", async () => {
    const u = await user(), other = await user();
    const d = await deck(u.id);
    expect((await putOg(d.id, other.cookie)).status).toBe(403);
    expect((await putOg(crypto.randomUUID(), u.cookie)).status).toBe(404);
    expect((await putOg(d.id, u.cookie, PNG, "image/jpeg")).status).toBe(400);
    expect((await putOg(d.id, u.cookie, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).status).toBe(400);
    expect((await row(d.id))!.og_image_version).toBeNull();
  });

  it("AI が中身を書き換えたら OG 画像は古い扱い（次に編集画面を開いた人が作り直す）", async () => {
    const u = await user();
    const d = await deck(u.id);
    expect((await putOg(d.id, u.cookie)).status).toBe(200);
    const issued = await (await SELF.fetch(`${BASE}/api/decks/${d.id}/agent-token`, { method: "POST", headers: { cookie: u.cookie, origin: BASE } })).json<{ token: string }>();
    const state = await (await SELF.fetch(`${BASE}/api/agent/deck`, { headers: { authorization: `Bearer ${issued.token}` } })).json<{ content: { title: string } }>();
    const put = await SELF.fetch(`${BASE}/api/agent/deck`, {
      method: "PUT",
      headers: { authorization: `Bearer ${issued.token}`, "content-type": "application/json" },
      body: JSON.stringify({ ...state.content, title: "AIが直した" }),
    });
    expect(put.status).toBe(200);
    expect((await row(d.id))!.og_image_version).toBeNull();
    expect(ogImageOf(await (await SELF.fetch(`${BASE}/d/${d.slug}`)).text())).toMatch(/\/og-default\.png$/);
  });

  it("説明に枚数は出さない（オーナー 2026-11-29）", async () => {
    const owner = await user();
    const d = await deck(owner.id);
    const html = await (await SELF.fetch(`${BASE}/d/${d.slug}`)).text();
    expect(html).toContain('<meta property="og:description" content="events lab のスライド" />');
    expect(html).not.toMatch(/枚）/);
  });

  it("無い slug は素の SPA の HTML（題名を出さない）", async () => {
    const res = await SELF.fetch(`${BASE}/d/nosuchdeck0`);
    const html = await res.text();
    expect(html).not.toContain("events lab のスライド");
  });
});
