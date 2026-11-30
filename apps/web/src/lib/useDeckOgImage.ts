import { useEffect, useRef } from "react";
import { deckOgSlideKey, type DeckContent } from "@eventer/shared";
import { generateDeckOgPng, uploadDeckOgImage } from "./deckOgImage.js";

/** 保存してから作り直すまでの間（続けて打っている間に何度も上げない） */
export const DECK_OG_DEBOUNCE_MS = 4000;

/**
 * 編集画面で、スライドの OG 画像（1枚目）を必要なときだけ作り直して上げる
 * （docs/slide-editor.md「共有リンクと OG 画像」）。
 *
 * - 保存済み（saved）で、保存済みの1枚目がサーバーの記録（ogImageSlide）と違うときだけ作る。
 *   OG 画像がまだ無い（ogImageVersion が null。前からあるデッキ・AI や取り込みが書き換えた後）ときも作る
 * - 保存してから DECK_OG_DEBOUNCE_MS 待って、その間にまた変わったら待ち直す
 * - 失敗しても編集は止めない（次に保存したときにまた試す）
 */
export function useDeckOgImage(opts: {
  deckId: string;
  enabled: boolean;
  saved: boolean;
  content: DeckContent | null;
  ogImageVersion: number | null | undefined;
  ogImageSlide: string | null | undefined;
}) {
  const { deckId, enabled, saved, content, ogImageVersion, ogImageSlide } = opts;
  /** いまサーバーにある OG 画像を作った1枚目。上げられたらここを進める */
  const uploaded = useRef<string | null>(ogImageVersion ? (ogImageSlide ?? null) : null);
  const key = content ? deckOgSlideKey(content) : null;

  useEffect(() => {
    if (!enabled || !saved || !content || key === null || key === uploaded.current) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const png = await generateDeckOgPng(content);
          if (cancelled) return;
          await uploadDeckOgImage(deckId, png);
          uploaded.current = key;
        } catch {
          /* 作れなくても編集は続ける。次に保存したときにまた試す */
        }
      })();
    }, DECK_OG_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled, saved, key, deckId]);
}
