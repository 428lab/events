# アプリの運用者（管理者）を増やす

オーナー決定（kojira 2026-11-30）:「システム運用者を増やせる機能を追加したい。今は私だけなので、私がいなくなったらまずい」。

## 誰が運用者か

運用者（アプリ運営管理者）は、次のどちらかに当てはまる**在籍中**のユーザー（退会の猶予期間中は数えない）。

1. **設定ファイルの運用者**: 環境変数 `ADMIN_DISCORD_IDS`（`wrangler.toml` の `[vars]` ／ ローカルは `.dev.vars`）の Discord ID に一致するユーザー。最初の運用者で、画面からは外せない（外すには設定を変えて配備し直す）。
2. **追加した運用者**: 管理画面（運用設定 → 運用者）で、運用者が追加したユーザー。表 `app_operator`（migration `0136`）に載る。ログイン方法は問わない（Nostr・Bluesky などでもよい）。

運用者は、すべての管理機能を使える。管理画面、全イベントの運営権限、問い合わせ・通報への対応、KPI、監査ログ、運用者の追加・削除が含まれる。権限の段階は無い。

## 判定は1か所

- SQL: `auth/admin.ts` の `appAdminSql(userRow, adminIds)`。`userRow` は user 表の行の別名、`adminIds` は `adminIds()`（設定の Discord ID の JSON）を束縛した式。イベントの運営資格（`eventManagerSql`）、イベント作成・更新のコミュニティ付け替え、アンケート回答、会場オファー、アカウント変更時のアクセス版（`accountAccessRevision`）が、すべてこれを使う。
- JS: `isAppAdmin(user)`（DB を見るので非同期）。設定ファイルの運用者かどうかだけは `isConfigAdmin(user)`。
- 運営宛ての通知（問い合わせ・異常行動）の宛先: `usersRepo.listAppAdminIds()`。

## API（運用者だけ）

| メソッド・パス | 内容 |
| --- | --- |
| `GET /api/admin/operators` | `{operators: [{user, source: "config" \| "added", addedBy, createdAt}]}` |
| `POST /api/admin/operators` | `{username}`（`@` は付けても付けなくてもよい）。同じオリジンだけ。知らないハンドル・退会申請中は 404 `user_not_found`、すでに運用者なら 409 `already_operator` |
| `DELETE /api/admin/operators/:userId` | 同じオリジンだけ。設定ファイルの運用者は 400 `config_admin`。**最後の運用者は外せない**（409 `last_admin`。判定と削除は1文なので、同時に外し合っても0人にならない）。自分を外すのは、ほかに運用者がいればできる |

追加・削除は監査ログに残す（`app_operator_add` / `app_operator_remove`）。

## 退会・統合

- 完全削除で `app_operator` の行は消える（CASCADE）。追加した人が消えても、追加された運用者は残る（`added_by` は SET NULL）。
- 統合では、どちらかが運用者なら統合後も運用者（`accountMerge.ts` (3-c)）。

## アプリの外の権限

この機能で増えるのは、アプリの中の運用者だけ。サーバーを置いているホスティングのアカウント、DB・ドメイン、配備に使う API トークン、ソースのリポジトリの管理権限は、アプリの外にある。それぞれのサービスで別にメンバーを招待しておくこと。そうしないと、運用者が増えても本番の配備や障害対応はできない。
