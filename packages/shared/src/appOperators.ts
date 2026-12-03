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

/** 追加の候補（管理者だけが引ける。在籍中のユーザーを名前・ハンドルの部分一致で最大 OPERATOR_CANDIDATE_LIMIT 件）。
 * isAdmin は、すでに運用者（設定ファイル・追加）かどうか（候補には出すが、追加できないことを示す） */
export const OPERATOR_CANDIDATE_LIMIT = 10;
export interface AppOperatorCandidate extends AppOperatorUser {
  isAdmin: boolean;
}
export interface AppOperatorCandidatesPayload {
  candidates: AppOperatorCandidate[];
}

