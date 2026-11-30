import type { Context } from "hono";
import type { AppEnv } from "../types.js";
import { getBucket } from "../runtime.js";
import { normalizeImageMime, safeServeMime } from "../lib/imageMime.js";
import { decksRepo } from "../db/repositories/decks.js";
import { DECK_OG_MAX_BYTES, deckOgSlideKey } from "@eventer/shared";

const MAX_BYTES = 6 * 1024 * 1024; // 6MB
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** R2 key of a deck image. Shared with the agent upload (routes/deckAgent.ts). */
export const deckImageR2Key = (deckId: string, imageId: string) =>
  `deck-images/${deckId}/${imageId}`;

/** 公開: スライド画像の取得（imageId は一意なので長期キャッシュ） */
export async function getDeckImage(c: Context<AppEnv>) {
  const imageId = c.req.param("imageId")!;
  if (!UUID_RE.test(imageId)) return c.json({ error: "not_found" }, 404);
  const obj = await getBucket().get(deckImageR2Key(c.req.param("id")!, imageId));
  if (!obj) return c.json({ error: "not_found" }, 404);
  return new Response(obj.body as unknown as ReadableStream, {
    headers: {
      "Content-Type": safeServeMime(obj.httpMetadata?.contentType),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}

/** 編集できる人（個人のデッキは持ち主、チームのスライドはそのチームのいまのメンバー）:
 * スライド画像のアップロード（生バイナリ）。URL を返す */
export async function putDeckImage(c: Context<AppEnv>) {
  const id = c.req.param("id")!;
  const found = await decksRepo.findForEdit(id, c.get("user").id);
  if (found.status === "not_found") return c.json({ error: "not_found" }, 404);
  if (found.status === "forbidden") {
    return c.json({ error: "forbidden" }, 403);
  }
  if (found.status === "agent_writing") return c.json({ error: "agent_writing", agent: found.lock }, 423);
  const mime = normalizeImageMime(c.req.header("content-type"));
  if (!mime) {
    return c.json({ error: "invalid_content_type" }, 400);
  }
  if (Number(c.req.header("content-length") ?? "0") > MAX_BYTES) {
    return c.json({ error: "too_large", maxBytes: MAX_BYTES }, 413);
  }
  const body = await c.req.arrayBuffer();
  if (body.byteLength === 0) return c.json({ error: "empty_body" }, 400);
  if (body.byteLength > MAX_BYTES) {
    return c.json({ error: "too_large", maxBytes: MAX_BYTES }, 413);
  }
  const imageId = crypto.randomUUID();
  await getBucket().put(deckImageR2Key(id, imageId), body, {
    httpMetadata: { contentType: mime },
  });
  return c.json({ url: `/api/decks/${id}/images/${imageId}` });
}

/** R2 key of a deck's OG image. One per deck (overwritten); the URL's ?v= busts caches.
 * Lives under the deck's image prefix so deck deletion and account purge remove it too. */
export const deckOgR2Key = (deckId: string) => `deck-images/${deckId}/og.png`;

/** 編集できる人: OG 画像（1枚目のスライドをブラウザで PNG にしたもの）を上げる
 * （docs/slide-editor.md「共有リンクと OG 画像」）。どの1枚目から作ったかは、保存済みの中身から
 * サーバーが記録する（編集画面は保存してから上げる） */
export async function putDeckOgImage(c: Context<AppEnv>) {
  const id = c.req.param("id")!;
  if (c.req.header("Origin") !== new URL(c.req.url).origin) return c.json({ error: "forbidden_origin" }, 403);
  const userId = c.get("user").id;
  const found = await decksRepo.findForEdit(id, userId);
  if (found.status === "not_found") return c.json({ error: "not_found" }, 404);
  if (found.status === "forbidden") return c.json({ error: "forbidden" }, 403);
  if (found.status === "agent_writing") return c.json({ error: "agent_writing", agent: found.lock }, 423);
  const mime = (c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (mime !== "image/png") return c.json({ error: "invalid_content_type" }, 400);
  if (Number(c.req.header("content-length") ?? "0") > DECK_OG_MAX_BYTES) {
    return c.json({ error: "too_large", maxBytes: DECK_OG_MAX_BYTES }, 413);
  }
  const body = await c.req.arrayBuffer();
  if (body.byteLength === 0) return c.json({ error: "empty_body" }, 400);
  if (body.byteLength > DECK_OG_MAX_BYTES) return c.json({ error: "too_large", maxBytes: DECK_OG_MAX_BYTES }, 413);
  // PNG の先頭バイト
  const head = new Uint8Array(body, 0, Math.min(8, body.byteLength));
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (head.length < 8 || PNG.some((b, i) => head[i] !== b)) return c.json({ error: "invalid_content_type" }, 400);
  await getBucket().put(deckOgR2Key(id), body, { httpMetadata: { contentType: "image/png" } });
  const version = Date.now();
  if (!(await decksRepo.setOgImage(id, userId, version, deckOgSlideKey(found.deck.content)))) {
    return c.json({ error: "forbidden" }, 403);
  }
  return c.json({ version });
}

/** 公開: OG 画像（デッキは slug を知っていれば誰でも見られるので同じ扱い）。?v= で版を区切るので長期キャッシュ */
export async function getDeckOgImage(c: Context<AppEnv>) {
  const obj = await getBucket().get(deckOgR2Key(c.req.param("id")!));
  if (!obj) return c.json({ error: "not_found" }, 404);
  return new Response(obj.body as unknown as ReadableStream, {
    headers: {
      "Content-Type": "image/png",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
