import { z } from "zod";

/** 監査ログに記録する重要操作の種類 (#248) */
export const AUDIT_ACTIONS = [
  "account_merge",
  /** 猶予期間 (#250) 以前の即時退会。過去ログの表示互換のため定義に残す */
  "account_delete",
  /** 退会リクエスト（猶予期間の開始） (#250) */
  "account_delete_requested",
  /** 猶予期間の経過後に行う完全削除（日次バッチ） (#250) */
  "account_delete_completed",
  /** 猶予期間中のログインによる復帰 (#250) */
  "account_restore",
  "identity_takeover",
  /** ログイン中の本人がログイン方法を連携した（新規作成時の最初の連携は除く） */
  "identity_link",
  /** 本人がログイン方法の連携を外した */
  "identity_unlink",
  /** 運営がイベントの採点結果をすべて消した（未開始に戻す） */
  "scores_reset",
  /** 運営が参加者を「キャンセル扱い」にした（無断欠席にしない。当日・開始後の連絡など） */
  "participation_cancel_by_staff",
  "chat_channel_reset",
  "admin_setting_change",
  /** 運営によるイベント内コンテンツの非表示 (#278) */
  "content_hide",
  /** 上記の復元 (#278) */
  "content_restore",
  /** 運営によるチャットの発言者単位の締め出し (#283) */
  "chat_author_block",
  /** 上記の解除 (#283) */
  "chat_author_unblock",
  /** アプリの運用者（管理者）の追加（docs/app-operators.md） */
  "app_operator_add",
  /** 上記の削除 */
  "app_operator_remove",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** 画面表示用の日本語ラベル。未知の値はそのまま表示する */
export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  account_merge: "アカウント統合",
  account_delete: "退会（旧・即時削除）",
  account_delete_requested: "退会の申請",
  account_delete_completed: "退会の完全削除",
  account_restore: "退会の取り消し（復帰）",
  identity_takeover: "連携の引き取り",
  identity_link: "ログイン方法の連携",
  identity_unlink: "ログイン方法の連携解除",
  scores_reset: "採点結果の消去",
  participation_cancel_by_staff: "参加のキャンセル扱い（運営）",
  chat_channel_reset: "チャンネルのリセット",
  admin_setting_change: "運用設定の変更",
  content_hide: "コンテンツの非表示",
  content_restore: "コンテンツの復元",
  chat_author_block: "チャットの発言者の締め出し",
  chat_author_unblock: "チャットの発言者の締め出しの解除",
  app_operator_add: "運用者の追加",
  app_operator_remove: "運用者の削除",
};

/** 監査ログ1件。ユーザー行が消えても辿れるよう、実行時点のハンドルを持つ */
export const auditLogSchema = z.object({
  id: z.string(),
  /** AuditAction のいずれか。将来追加された値も表示できるよう string で受ける */
  action: z.string(),
  actorUserId: z.string().nullable(),
  actorHandle: z.string(),
  targetUserId: z.string().nullable(),
  targetHandle: z.string(),
  /** JSON文字列。個人情報（メール・連絡先・本文など）は含めない */
  detail: z.string(),
  createdAt: z.number(),
});
export type AuditLog = z.infer<typeof auditLogSchema>;

/** 監査ログ一覧の1ページあたり件数 */
export const AUDIT_LOG_PAGE_SIZE = 50;

/** GET /api/admin/audit-logs のレスポンス */
export const auditLogsPayloadSchema = z.object({
  logs: z.array(auditLogSchema),
  total: z.number(),
  page: z.number(),
  limit: z.number(),
});
export type AuditLogsPayload = z.infer<typeof auditLogsPayloadSchema>;
