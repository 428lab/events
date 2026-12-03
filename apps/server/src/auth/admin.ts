import type { User } from "@eventer/shared";
import { env } from "../env.js";
import { one } from "../db/client.js";

/**
 * アプリ運営管理者（運用者）の定義。**ここ1か所**（docs/app-operators.md）。
 *
 * 管理者 = 設定 ADMIN_DISCORD_IDS の Discord ID に一致する在籍中のユーザー（最初の管理者）
 *        ＋ `app_operator` に載っている在籍中のユーザー（管理画面から追加）。
 *
 * - SQL 側は `appAdminSql(userRow, adminIds)`。`userRow` は user 表の行の別名（id と discord_id を持つ）、
 *   `adminIds` は設定の Discord ID の JSON 配列を束縛した式（`adminIds()` を呼び出し側で束縛する）。
 *   在籍中（deleted_at IS NULL）かは呼び出し側の user 行の条件が持つ（どの呼び出し側も持っている）。
 * - JS 側は `isAppAdmin(user)`（DB を見るので非同期）。リクエスト中のユーザー（currentUser）は在籍中なので、
 *   設定の一致か表の行があれば管理者。
 */
export function appAdminSql(userRow: string, adminIds: string): string {
  return `(${userRow}.discord_id IN (SELECT value FROM json_each(${adminIds}))
    OR EXISTS (SELECT 1 FROM app_operator app_op WHERE app_op.user_id = ${userRow}.id))`;
}

/** 設定ファイル（ADMIN_DISCORD_IDS）の管理者か。画面から外せない */
export function isConfigAdmin(user: Pick<User, "discordId">): boolean {
  return env.adminDiscordIds.includes(user.discordId);
}

/** アプリ運営管理者か（設定の管理者 または 追加された運用者）。user は在籍中であること */
export async function isAppAdmin(user: Pick<User, "id" | "discordId">): Promise<boolean> {
  if (isConfigAdmin(user)) return true;
  const row = await one<{ ok: number }>(
    `SELECT 1 AS ok FROM app_operator ao JOIN user u ON u.id = ao.user_id
      WHERE ao.user_id = ? AND u.deleted_at IS NULL`,
    user.id,
  );
  return row?.ok === 1;
}
