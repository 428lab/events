import { z } from "zod";

/**
 * アプリの運用者（管理者）を管理画面から増やす（docs/app-operators.md）。
 * 管理者 = 設定 ADMIN_DISCORD_IDS の Discord ID（"config"、画面から外せない）
 *        ＋ 管理画面で追加した在籍中のユーザー（"added"）。
 */
export const APP_OPERATOR_SOURCES = ["config", "added"] as const;
export type AppOperatorSource = (typeof APP_OPERATOR_SOURCES)[number];

export interface AppOperatorUser {
  id: string;
  username: string;
  name: string;
  avatarUrl: string | null;
}

export interface AppOperator {
  user: AppOperatorUser;
  source: AppOperatorSource;
  /** 追加した管理者（config は null。追加した人が退会したときも null） */
  addedBy: AppOperatorUser | null;
  /** 追加した時刻（config は null） */
  createdAt: number | null;
}

export interface AppOperatorsPayload {
  operators: AppOperator[];
}

/** 追加は username（@ なし）で指定する */
export const addAppOperatorInput = z.object({
  username: z.string().trim().transform((v) => v.replace(/^@/, "")).pipe(z.string().min(1).max(64)),
});
export type AddAppOperatorInput = z.infer<typeof addAppOperatorInput>;
