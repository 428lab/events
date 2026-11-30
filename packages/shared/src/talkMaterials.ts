import { z } from "zod";

/**
 * 参加者が各自出す発表資料（docs/talk-materials.md）。
 * 飛び込みLTなど、タイムテーブルのコマに紐付いていない人も、参加確定なら誰でも出せる
 * （期限なし・運営へのお知らせなし。オーナー 2026-11-29）。運営はあとでコマに付けられる。
 */

export const TALK_MATERIAL_TITLE_MAX = 120;
export const TALK_MATERIAL_URL_MAX = 500;

/** 資料の URL は https だけ（一覧でリンクとサムネに使う。javascript: や http: は弾く） */
const httpsUrl = z
  .string()
  .trim()
  .min(1)
  .max(TALK_MATERIAL_URL_MAX)
  .refine((v) => {
    try {
      return new URL(v).protocol === "https:";
    } catch {
      return false;
    }
  }, "https only");

/** 出す・直す。資料は「URL を貼る」か「自分の events lab のスライドを選ぶ（slug）」のどちらか1つ */
export const talkMaterialInput = z
  .object({
    title: z.string().trim().min(1).max(TALK_MATERIAL_TITLE_MAX),
    url: httpsUrl.optional(),
    deckSlug: z.string().trim().min(1).max(64).optional(),
  })
  .refine((v) => (v.url ? 1 : 0) + (v.deckSlug ? 1 : 0) === 1, "url or deckSlug");
export type TalkMaterialInput = z.infer<typeof talkMaterialInput>;

/** 運営がタイムテーブルのコマに付ける・外す（null で外す） */
export const attachTalkMaterialInput = z.object({
  scheduleItemId: z.string().min(1).max(64).nullable(),
});
export type AttachTalkMaterialInput = z.infer<typeof attachTalkMaterialInput>;

export const talkMaterialSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string(),
  /** 一覧のサムネ（events lab のスライドはその OG 画像、ほかは URL 先の og:image）。空文字=なし */
  ogImage: z.string(),
  poster: z.object({
    id: z.string(),
    username: z.string(),
    name: z.string(),
    avatarUrl: z.string().nullable(),
  }),
  /** 運営が付けたタイムテーブルのコマ（参加者に見せるコマだけ。付いていない・見せないコマなら null） */
  scheduleItem: z.object({ id: z.string(), title: z.string() }).nullable(),
  /** 自分が出したもの（直す・消すを出す） */
  mine: z.boolean(),
});
export type TalkMaterial = z.infer<typeof talkMaterialSchema>;

export interface TalkMaterialsResponse {
  materials: TalkMaterial[];
  /** 自分も出せるか（参加確定・運営） */
  canPost: boolean;
  /** 運営か（誰のものでも消せる・コマに付けられる） */
  canManage: boolean;
}
