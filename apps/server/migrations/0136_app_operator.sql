-- アプリの運用者（管理者）を管理画面から増やす（docs/app-operators.md）。
--
-- 管理者 = 設定 ADMIN_DISCORD_IDS の Discord ID（最初の管理者・設定ファイル）
--        ＋ この表に載っている在籍中のユーザー（画面から追加）。
-- 判定は auth/admin.ts の appAdminSql / isAppAdmin の1か所。
-- user_id: 運用者。退会の完全削除で行ごと消える（CASCADE）。猶予期間中（deleted_at あり）は管理者に数えない。
-- added_by: 追加した管理者。表示用で、その人が退会しても運用者は残す（SET NULL）。
CREATE TABLE app_operator (
  user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  added_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
