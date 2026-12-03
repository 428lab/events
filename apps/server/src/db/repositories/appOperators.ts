import { OPERATOR_CANDIDATE_LIMIT, type AppOperator, type AppOperatorCandidate, type AppOperatorUser } from "@eventer/shared";
import { appAdminSql } from "../../auth/admin.js";
import { env } from "../../env.js";
import { many, runCount } from "../client.js";
import { adminIds } from "./eventAccessInvites.js";

/** 管理者として数える在籍中のユーザー（設定 ＋ 追加）。判定は appAdminSql の1か所 */
const activeAdminCountSql = `(SELECT COUNT(*) FROM user adm WHERE adm.deleted_at IS NULL AND ${appAdminSql("adm", "?")})`;

interface OperatorRow {
  id: string;
  username: string;
  global_name: string | null;
  avatar_url: string | null;
  discord_id: string;
  op_created_at: number | null;
  by_id: string | null;
  by_username: string | null;
  by_global_name: string | null;
  by_avatar_url: string | null;
}

const toUser = (id: string, username: string, globalName: string | null, avatarUrl: string | null): AppOperatorUser =>
  ({ id, username, name: globalName ?? username, avatarUrl });

/** アプリの運用者（docs/app-operators.md） */
export const appOperatorsRepo = {
  /** 追加の候補（管理者の画面のインクリメンタル検索）。在籍中のユーザーを、ハンドル・表示名の部分一致で引く。
   * 前方一致を先に並べる。LIKE の % と _ はエスケープする */
  async candidates(query: string): Promise<AppOperatorCandidate[]> {
    const q = query.trim().replace(/^@/, "");
    if (!q) return [];
    // LIKE の特殊文字をエスケープする（エスケープ文字は !）。SQLite の LIKE は ASCII の大小を区別しない
    const esc = q.replace(/[!%_]/g, (m) => `!${m}`);
    const like = `%${esc}%`;
    const prefix = `${esc}%`;
    const rows = await many<{ id: string; username: string; global_name: string | null; avatar_url: string | null; is_admin: number }>(
      `SELECT u.id, u.username, u.global_name, u.avatar_url, ${appAdminSql("u", "?")} AS is_admin
         FROM user u
        WHERE u.deleted_at IS NULL
          AND (u.username LIKE ? ESCAPE '!' OR u.global_name LIKE ? ESCAPE '!')
        ORDER BY (u.username LIKE ? ESCAPE '!' OR u.global_name LIKE ? ESCAPE '!') DESC,
                 length(u.username), u.username
        LIMIT ${OPERATOR_CANDIDATE_LIMIT}`,
      adminIds(), like, like, prefix, prefix,
    );
    return rows.map((r) => ({ ...toUser(r.id, r.username, r.global_name, r.avatar_url), isAdmin: Boolean(r.is_admin) }));
  },

  /** 管理者の一覧（設定の管理者＋追加された運用者。在籍中だけ） */
  async list(): Promise<AppOperator[]> {
    const rows = await many<OperatorRow>(
      `SELECT u.id, u.username, u.global_name, u.avatar_url, u.discord_id,
              ao.created_at AS op_created_at,
              b.id AS by_id, b.username AS by_username, b.global_name AS by_global_name, b.avatar_url AS by_avatar_url
         FROM user u
         LEFT JOIN app_operator ao ON ao.user_id = u.id
         LEFT JOIN user b ON b.id = ao.added_by AND b.deleted_at IS NULL
        WHERE u.deleted_at IS NULL AND ${appAdminSql("u", "?")}
        ORDER BY COALESCE(ao.created_at, 0), u.created_at, u.id`,
      adminIds(),
    );
    const config = new Set(env.adminDiscordIds);
    return rows.map((r) => {
      // 設定にあれば設定の管理者として出す（表にもあっても、画面から外せないのは設定のほう）
      const isConfig = config.has(r.discord_id);
      return {
        user: toUser(r.id, r.username, r.global_name, r.avatar_url),
        source: isConfig ? "config" : "added",
        addedBy: !isConfig && r.by_id ? toUser(r.by_id, r.by_username!, r.by_global_name, r.by_avatar_url) : null,
        createdAt: isConfig ? null : r.op_created_at,
      };
    });
  },

  /** 追加する。在籍中のユーザーで、まだ管理者でないときだけ。追加できたら true */
  async add(userId: string, addedBy: string, now = Date.now()): Promise<boolean> {
    return (await runCount(
      `INSERT INTO app_operator (user_id, added_by, created_at)
       SELECT u.id, ?, ? FROM user u
        WHERE u.id = ? AND u.deleted_at IS NULL AND NOT ${appAdminSql("u", "?")}
       ON CONFLICT(user_id) DO NOTHING`,
      addedBy, now, userId, adminIds(),
    )) > 0;
  },

  /** 外す。**最後の管理者は外さない**（外した後に在籍中の管理者が1人以上残るときだけ）。
   * 判定と削除を1文にするので、2人が同時に互いを外しても0人にはならない。外せたら true */
  async remove(userId: string): Promise<boolean> {
    return (await runCount(
      `DELETE FROM app_operator WHERE user_id = ?
         AND ${activeAdminCountSql} - (SELECT COUNT(*) FROM user t WHERE t.id = ? AND t.deleted_at IS NULL) >= 1`,
      userId, adminIds(), userId,
    )) > 0;
  },
};
