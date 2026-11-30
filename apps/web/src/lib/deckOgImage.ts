import { DECK_H, DECK_OG_H, DECK_OG_W, DECK_W } from "@eventer/shared";
import type { DeckContent, DeckElement, DeckSlide } from "@eventer/shared";
import { ensureDeckFonts } from "./deckFonts.js";

/**
 * スライドの OG 画像（docs/slide-editor.md「共有リンクと OG 画像」）。1枚目を 1200x675 の PNG にする。
 *
 * サーバーでは描けないので、編集画面（ブラウザ）が canvas に直接描く。描き方は SlideStage と同じ
 * （背景・要素の位置と回転・文字の大きさ・色・太字・斜体・揃え・折り返し、画像は contain）。
 * 画像は fetch して Blob から描く（別オリジンの画像をそのまま描くと canvas が汚れて PNG にできない）。
 * 取れなかった画像は灰色の枠にして、画像1枚のために全体を失敗させない。
 */

const LINE_HEIGHT = 1.3;
const DEFAULT_FONT = `"Plus Jakarta Sans", "Noto Sans JP", system-ui, sans-serif`;

function cssFamily(family: string | undefined): string {
  if (!family) return DEFAULT_FONT;
  if (family === "serif" || family === "monospace") return family;
  return `"${family}", ${DEFAULT_FONT}`;
}

async function loadImage(src: string): Promise<ImageBitmap | null> {
  try {
    const res = await fetch(src, { mode: "cors", credentials: "omit" });
    if (!res.ok) return null;
    return await createImageBitmap(await res.blob());
  } catch {
    return null;
  }
}

/** 文字を枠の幅で折り返す（SlideStage の pre-wrap + break-word と同じく、改行を保ち、はみ出す所で折る） */
function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const ch of Array.from(para)) {
      const next = line + ch;
      if (line && ctx.measureText(next).width > maxWidth) {
        out.push(line);
        line = ch.trimStart();
      } else {
        line = next;
      }
    }
    out.push(line);
  }
  return out;
}

function drawText(ctx: CanvasRenderingContext2D, el: DeckElement) {
  const size = el.fontSize ?? 28;
  ctx.font = `${el.italic ? "italic " : ""}${el.bold ? 700 : 400} ${size}px ${cssFamily(el.fontFamily)}`;
  ctx.fillStyle = el.color ?? "#0f172a";
  ctx.textBaseline = "middle";
  const align = el.align ?? "left";
  ctx.textAlign = align;
  const lines = wrapLines(ctx, el.text ?? "", el.w);
  const lh = size * LINE_HEIGHT;
  // 縦は中央（SlideStage の alignItems: center）。枠からはみ出す分は切る（overflow: hidden）
  const top = el.h / 2 - (lines.length * lh) / 2;
  const x = align === "center" ? el.w / 2 : align === "right" ? el.w : 0;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, el.w, el.h);
  ctx.clip();
  lines.forEach((line, i) => ctx.fillText(line, x, top + lh * i + lh / 2));
  ctx.restore();
}

function drawImage(ctx: CanvasRenderingContext2D, el: DeckElement, bmp: ImageBitmap | null) {
  if (!bmp) {
    ctx.fillStyle = "#e5e7eb";
    ctx.fillRect(0, 0, el.w, el.h);
    return;
  }
  // object-fit: contain
  const s = Math.min(el.w / bmp.width, el.h / bmp.height);
  const w = bmp.width * s, h = bmp.height * s;
  ctx.drawImage(bmp, (el.w - w) / 2, (el.h - h) / 2, w, h);
}

/** 1枚目のスライドを描いた canvas（テストからも使う） */
export async function drawDeckOgCanvas(slide: DeckSlide | undefined, canvas: HTMLCanvasElement): Promise<void> {
  canvas.width = DECK_OG_W;
  canvas.height = DECK_OG_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas_unavailable");
  ctx.scale(DECK_OG_W / DECK_W, DECK_OG_H / DECK_H);
  ctx.fillStyle = slide?.background ?? "#ffffff";
  ctx.fillRect(0, 0, DECK_W, DECK_H);
  if (!slide) return;
  const images = await Promise.all(
    slide.elements.map((el) => (el.type === "image" && el.src ? loadImage(el.src) : Promise.resolve(null))),
  );
  slide.elements.forEach((el, i) => {
    ctx.save();
    // SlideStage と同じく、枠の中心で回す
    ctx.translate(el.x + el.w / 2, el.y + el.h / 2);
    if (el.rotation) ctx.rotate((el.rotation * Math.PI) / 180);
    ctx.translate(-el.w / 2, -el.h / 2);
    if (el.type === "image") drawImage(ctx, el, images[i] ?? null);
    else drawText(ctx, el);
    ctx.restore();
  });
}

/** デッキの1枚目から OG 画像（PNG）を作る。フォントを読み終えてから描く */
export async function generateDeckOgPng(content: DeckContent): Promise<Blob> {
  ensureDeckFonts(content);
  // canvas に描くだけでは書体が読み込まれないので、1枚目で使う書体をここで読む
  const texts = (content.slides[0]?.elements ?? []).filter((el) => el.type === "text" && el.text);
  try {
    await Promise.all(texts.map((el) =>
      document.fonts.load(`${el.italic ? "italic " : ""}${el.bold ? 700 : 400} ${el.fontSize ?? 28}px ${cssFamily(el.fontFamily)}`, el.text),
    ));
    await document.fonts.ready;
  } catch {
    /* フォントが読めなくても既定の書体で描く */
  }
  const canvas = document.createElement("canvas");
  await drawDeckOgCanvas(content.slides[0], canvas);
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!png) throw new Error("png_failed");
  return png;
}

/** 上げる（編集できる人だけ。サーバーが保存済みの1枚目を作り直しの目印として記録する） */
export async function uploadDeckOgImage(deckId: string, png: Blob): Promise<void> {
  const res = await fetch(`/api/decks/${deckId}/og-image`, {
    method: "PUT",
    headers: { "Content-Type": "image/png" },
    credentials: "include",
    body: png,
  });
  if (!res.ok) throw new Error("og_upload_failed");
}
