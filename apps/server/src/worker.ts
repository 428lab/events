import { getTalkMaterials, talkMaterialRoutes } from "./routes/talkMaterials.js";
import { eventPreSurveyRepo } from "./db/repositories/eventPreSurvey.js";
import { deleteMyEventAccess, eventAccessInviteRoutes, myEventInviteRoutes, myEventAccessRoutes } from "./routes/eventAccessInvites.js";
import { canViewEvent, eventResponseHeaders, requireEventAccess } from "./auth/eventAccess.js";
import { Hono } from "hono";
import { translations, type AppLanguage } from "@eventer/shared/i18n";
import { noticeText, requestLanguage, type NoticeKey } from "./lib/noticeText.js";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  bindEnv,
  getAssets,
  runWithExecutionContext,
  env,
  type Env,
} from "./runtime.js";
import {
  DECK_IMPORT_MAX_BYTES,
  EVENT_PHOTO_MAX_BYTES,
  EVENT_THUMBNAIL_MAX_BYTES,
  EVENT_VIDEO_MAX_BYTES,
  gamificationFromStats,
} from "@eventer/shared";
import type { Deck, Event, User } from "@eventer/shared";
import { authRoutes } from "./routes/auth.js";
import { eventRoutes } from "./routes/events.js";
import {
  eventStaffInviteRoutes,
  myStaffInviteRoutes,
} from "./routes/eventStaffInvites.js";
import { eventCohostRoutes } from "./routes/eventCohosts.js";
import { eventWebhookRoutes } from "./routes/webhooks.js";
import { scoringRoutes, getEventScoreResults } from "./routes/scoring.js";
import { awardRoutes, getEventAwards } from "./routes/awards.js";
import { meRoutes, postRestoreAccount } from "./routes/me.js";
import { getEventImage } from "./routes/images.js";
import { getEventDescriptionImage } from "./routes/eventDescriptionImages.js";
import { getUserCardImage } from "./routes/profileCardImages.js";
import { getUserAvatarImage } from "./routes/avatarImages.js";
import { publicRoutes } from "./routes/public.js";
import { inquiryRoutes, adminInquiryRoutes, eventInquiryRoutes } from "./routes/inquiries.js";
import { notificationRoutes } from "./routes/notifications.js";
import { communityRoutes } from "./routes/communities.js";
import { getCommunityImage } from "./routes/communityImages.js";
import { deckRoutes } from "./routes/decks.js";
import { getDeckImage, getDeckOgImage } from "./routes/deckImages.js";
import { decksRepo } from "./db/repositories/decks.js";
import { deckAgentRoutes } from "./routes/deckAgent.js";
import { liveSetRoutes } from "./routes/liveSets.js";
import { getLiveSetImage } from "./routes/liveSetImages.js";
import { liveControlRoutes } from "./routes/liveControl.js";
import { bgmRoutes, getBgmAudio } from "./routes/bgm.js";
import {
  eventPhotoRoutes,
  getEventPhotos,
  getEventPhotoImage,
  getEventPhotoVideo,
  getEventPhotoPoster,
  getEventPhotoThumbnail,
  getPhotoComments,
} from "./routes/eventPhotos.js";
import {
  eventCommentRoutes,
  getEventComments,
} from "./routes/eventComments.js";
import { eventLikeRoutes } from "./routes/eventLikes.js";
import { eventChatRoutes } from "./routes/eventChat.js";
import { staffChatRoutes } from "./routes/staffChat.js";
import { encryptedChatRoutes } from "./routes/encryptedChat.js";
import { eventQaRoutes } from "./routes/eventQa.js";
import {
  meetEventRoutes,
  meetScanRoutes,
} from "./routes/eventMeets.js";
import {
  getEventMeetPrizes,
  getMeetPrizeImage,
  meetPrizeRoutes,
} from "./routes/eventMeetPrizes.js";
import { eventBingoRoutes } from "./routes/eventBingo.js";
import { eventWarikanRoutes } from "./routes/eventWarikan.js";
import {
  eventScheduleRoutes,
  getEventTimetable,
} from "./routes/eventSchedule.js";
import {
  eventSurveyRoutes,
  getEventSurvey,
} from "./routes/eventSurvey.js";
import {
  eventPreSurveyRoutes,
  getPublicPreSurvey,
  postPublicPreSurveyResponse,
} from "./routes/eventPreSurvey.js";
import { attendanceCsvRoutes } from "./routes/attendanceCsv.js";
import { nameCardRoutes } from "./routes/nameCards.js";
import { cardDesignRoutes } from "./routes/cardDesigns.js";
import { cardDesignAssetRoutes } from "./routes/cardDesignAssets.js";
import {
  analyticsRoutes,
  adminStatsRoutes,
  recordEventView,
} from "./routes/analytics.js";
import { currentUser, pendingDeletionUser, requireAuth } from "./auth/session.js";
import { PROVIDERS, providerConfigured } from "./auth/providers.js";
import { eventsRepo } from "./db/repositories/events.js";
import { usersRepo } from "./db/repositories/users.js";
import { gamificationRepo } from "./db/repositories/gamification.js";
import {
  feedRss,
  feedJson,
  feedIcs,
  feedRequestsRss,
  feedRequestsJson,
} from "./routes/feeds.js";
import {
  eventRequestRoutes,
  publicEventRequestRoutes,
} from "./routes/eventRequests.js";
import { eventRequestsRepo } from "./db/repositories/eventRequests.js";
import { followRoutes } from "./routes/follows.js";
import {
  publicVenueRoutes,
  venueRoutes,
  getVenueImage,
  getVenuePhotos,
  getVenuePhotoImage,
} from "./routes/venues.js";
import { venueOfferRoutes } from "./routes/venueOffers.js";
import { emailRoutes } from "./routes/email.js";
import { sendEventReminders } from "./lib/reminders.js";
import { publishDueEvents } from "./lib/scheduledPublish.js";
import { WorkerEntrypoint } from "cloudflare:workers";
import { purgeDeletedAccounts } from "./lib/purgeDeleted.js";
import { drainBroadcastEmails } from "./lib/broadcast.js";
import { eventBroadcastRoutes } from "./routes/eventBroadcast.js";
import { eventTodoRoutes } from "./routes/eventTodos.js";
import { eventDutyRoutes } from "./routes/eventDuties.js";
import {
  adminBroadcastEmailRoutes,
  adminPurgeDeletedRoutes,
  adminReminderRoutes,
  adminScheduledPublishRoutes,
} from "./routes/adminReminders.js";
import { adminSettingsRoutes } from "./routes/adminSettings.js";
import { adminOperatorRoutes } from "./routes/adminOperators.js";
import { adminAuditRoutes } from "./routes/adminAudit.js";
import { adminKpiRoutes } from "./routes/adminKpi.js";
import {
  adminAbuseRoutes,
  adminRunDetectAbuseRoutes,
} from "./routes/adminAbuse.js";
import { detectAbuse } from "./lib/detectAbuse.js";
import { adminModerationRoutes } from "./routes/adminModeration.js";
import { adminTrendingRoutes } from "./routes/adminTrending.js";

const api = new Hono();
// API の応答は、指定が無ければ保存させない（private, no-store）。iPhone のホーム画面アプリ（PWA）が
// /api/auth/me の「ログイン中」を覚えたまま出し、ログアウトしても自分のアイコンが残っていた
// （オーナー 2026-12-10）。画像など長く持たせたいものは各ルートが自分で Cache-Control を付けるので、
// それは上書きしない（返したあとで、付いていないときだけ足す）
api.use("*", async (c, next) => {
  await next();
  if (!c.res.headers.has("Cache-Control")) {
    c.res = new Response(c.res.body, c.res);
    c.res.headers.set("Cache-Control", "private, no-store");
  }
});
// PNG denial headers must precede authentication and the global body limit.
for (const path of ["/me/card-image", "/users/:id/card-image"])
  api.use(path, async (c, next) => { c.header("Cache-Control", "private, no-store"); c.header("Vary", "Cookie"); await next(); });
const DEFAULT_BODY_MAX = 8 * 1024 * 1024;
// This terminal ownership-only exit precedes the common gates, so apply the
// same body cap here as well. No other verb bypasses the event gate.
api.delete("/events/:id/access", requireAuth, bodyLimit({
  maxSize: DEFAULT_BODY_MAX,
  onError: (c) => c.json({ error: "too_large" }, 413),
}), deleteMyEventAccess);
// All event paths share a visibility gate, before media and body processing.
api.use("/events/:id/*", requireEventAccess);
// リクエストボディの上限。既定は最大の画像アップロード 6MB より少し上。
// 動画アップロード (#408) のパスだけ、本体＋ポスター＋multipart 境界ぶんまで広げる。
// 通常の門はこの1枚（先行する本人退出だけは上で同じ上限）。ルート内の
// 個別上限（EVENT_VIDEO_MAX_BYTES 等）はこの門をくぐった後の検証
const VIDEO_BODY_MAX =
  EVENT_VIDEO_MAX_BYTES + EVENT_PHOTO_MAX_BYTES + EVENT_THUMBNAIL_MAX_BYTES + 1024 * 1024;
const VIDEO_UPLOAD_PATH = /^\/api\/events\/[^/]+\/videos$/;
api.use("*", (c, next) => {
  const isVideoUpload =
    c.req.method === "POST" && VIDEO_UPLOAD_PATH.test(c.req.path);
  // AI エージェントのデッキ書き込み (docs/agent-deck-token.md) も同じ JSON 原稿なので同じ上限
  const isDeckImport = (c.req.method === "POST" && c.req.path === "/api/decks/import") ||
    (c.req.method === "PUT" && c.req.path === "/api/agent/deck");
  if (isDeckImport) {
    c.header("Cache-Control", "no-store");
    // Hono skips cumulative reading when Content-Length is present. Force this
    // one gate to count the actual stream, even for a misleading declared size.
    const headers = new Headers(c.req.raw.headers);
    headers.delete("Content-Length");
    c.req.raw = new Request(c.req.raw, { headers });
  }
  return bodyLimit({
    maxSize: isDeckImport ? DECK_IMPORT_MAX_BYTES : isVideoUpload ? VIDEO_BODY_MAX : DEFAULT_BODY_MAX,
    onError: (cc) => cc.json({ error: "too_large" }, 413),
  })(c, next);
});
api.get("/health", (c) =>
  c.json({ ok: true, discordConfigured: env.discordConfigured }),
);
api.route("/auth", authRoutes);
// 公開: メール配信停止（署名付きリンク。認証不要） (#126)
api.route("/email", emailRoutes);
// 公開: 開催前イベント一覧（認証不要）
api.route("/public", publicRoutes);
// 公開: 開催前アンケート (#444)（認証不要。門は128bitトークン。
// 応答にイベント本体の情報は一切載せない）
api.get("/public/pre-surveys/:token", getPublicPreSurvey);
api.post("/public/pre-surveys/:token/responses", postPublicPreSurveyResponse);
// 公開: イベントのたまご一覧・詳細（認証不要）
api.route("/public/event-requests", publicEventRequestRoutes);
// イベントのたまご（投稿・賛同・開催宣言。要認証）
api.route("/event-requests", eventRequestRoutes);
// 公開: 会場一覧・詳細・カバー画像（認証不要）
api.get("/venues/:id/image", getVenueImage);
api.get("/venues/:id/photos", getVenuePhotos);
api.get("/venues/:id/photos/:photoId/image", getVenuePhotoImage);
api.route("/public/venues", publicVenueRoutes);
// 会場の登録・編集（要認証）
api.route("/venues", venueRoutes);
// 会場オファー（要認証）
api.route("/venue-offers", venueOfferRoutes);
// 公開: イベント画像（認証不要。eventRoutes(要認証)より先に登録）
api.get("/events/:id/image", getEventImage);
// 説明文・参加者限定文章の差し込み画像 (D-DESC-IMAGE)。門は手前の requireEventAccess
// （イベントを見られる人）と推測不能な id。eventRoutes(要認証)より先に登録
api.get("/events/:id/description-images/:imageId", getEventDescriptionImage);
// 公開: 表彰内容（認証不要。eventRoutes より先に登録）
api.get("/events/:id/awards", getEventAwards);
// 公開: 出会いの景品一覧 (#431)（認証不要。オフのイベントは404で存在ごと隠す。
// eventRoutes より先に登録）
api.get("/events/:id/meet-prizes", getEventMeetPrizes);
// 公開: 景品画像 (#434)（認証不要。オフのイベントは staff 以外 404）
api.get("/events/:id/meet-prizes/:prizeId/image", getMeetPrizeImage);
// 公開: 採点結果一覧（締切後/終了後のみ。eventRoutes より先に登録）
api.get("/events/:id/scores/results", getEventScoreResults);
// 公開/参加者限定: イベント写真・動画（photos_public 判定は各ハンドラ内。eventRoutes より先に登録）
api.get("/events/:id/photos", getEventPhotos);
api.get("/events/:id/photos/:photoId/image", getEventPhotoImage);
api.get("/events/:id/photos/:photoId/video", getEventPhotoVideo);
api.get("/events/:id/photos/:photoId/poster", getEventPhotoPoster);
api.get("/events/:id/photos/:photoId/thumbnail", getEventPhotoThumbnail);
api.get("/events/:id/photos/:photoId/comments", getPhotoComments);
// 公開: イベントコメント一覧（下書きはメンバーのみ。eventRoutes より先に登録）
api.get("/events/:id/comments", getEventComments);
// 公開: タイムテーブル (#116)（下書きはメンバーのみ。eventRoutes より先に登録）
api.get("/events/:id/timetable", getEventTimetable);
// 公開: 参加者が出した発表資料（docs/talk-materials.md。門は requireEventAccess。eventRoutes より先に登録）
api.get("/events/:id/talk-materials", getTalkMaterials);
// 公開: 事前アンケートの質問 (#152)（下書きはメンバーのみ。eventRoutes より先に登録）
api.get("/events/:id/survey", getEventSurvey);
// 公開: アクセス計測ビーコン（eventRoutes より先に登録）
api.post("/events/:id/view", recordEventView);
api.route("/events", eventRoutes);
api.route("/events", scoringRoutes);
api.route("/events", awardRoutes);
api.route("/events", liveControlRoutes);
api.route("/events", eventPhotoRoutes);
api.route("/events", eventCommentRoutes);
// いいね (#155)（参加確定メンバーのみ。要認証）
api.route("/events", eventLikeRoutes);
// Nostrイベントチャットの紐付け (#199)（参加確定メンバーのみ。要認証）
api.route("/events", eventChatRoutes);
// スタッフ用チャットルームの鍵配布 (#382)（そのイベントの参加確定スタッフのみ。要認証。
// 参加者向けの経路は1本も作らない。公開前から使える）
api.route("/events", staffChatRoutes);
// 参加者のみ（暗号化）の参加者チャットの鍵配布 (#582)（参加確定メンバーのみ。要認証。
// 管理者のバイパスは通さない。資格を失った人は取得のたびに照合して鍵を回す）
api.route("/events", encryptedChatRoutes);
// Q&A (#216)（質問の投稿・投票は参加確定メンバー、回答済み・ピックアップ・非表示は staff。要認証）
api.route("/events", eventQaRoutes);
// 参加者への一斉連絡 (#172)（送信・履歴閲覧ともそのイベントのスタッフのみ。要認証）
api.route("/events", eventBroadcastRoutes);
// イベントの主催者への問い合わせ (D-EVENT-CONTACT)（送るのはイベントを見られる人、
// 一覧・返信・完了はそのイベントの確定スタッフのみ。要認証）
api.route("/events", eventInquiryRoutes);
// 出会った記録 (#189)（参加確定メンバー同士。要認証）
api.route("/events", meetEventRoutes);
// 出会いの景品引き換え (#431)（設定・デスク・締めはそのイベントのスタッフのみ。要認証）
api.route("/events", meetPrizeRoutes);
// 数字ビンゴ (#436)（確定メンバーのみ。公開の口は無い。要認証）
api.route("/events", eventBingoRoutes);
// 割り勘 (#556)（確定メンバーと帳簿の当事者のみ。公開の口は無い。要認証）
api.route("/events", eventWarikanRoutes);
api.route("/events", eventScheduleRoutes);
// 発表資料を出す・直す・消す・コマに付ける（docs/talk-materials.md）
api.route("/events", talkMaterialRoutes);
// 準備の段取り TODO とガントチャート (#393)（そのイベントのスタッフのみ。要認証。
// 参加者向けの経路は1本も作らない）
api.route("/events", eventTodoRoutes);
// スタッフの役割タグと持ち場 (#384)（そのイベントのスタッフのみ。要認証。
// 参加者向けの経路は1本も作らない）
api.route("/events", eventDutyRoutes);
// 事前アンケート (#152)（質問保存・回答・スタッフ閲覧。要認証）
api.route("/events", eventSurveyRoutes);
// 開催前アンケート (#444) の管理（そのイベントのスタッフのみ。要認証）
api.route("/events", eventPreSurveyRoutes);
// 入館名簿CSV (#154)（staff または成立会場の運営者。要認証）
api.route("/events", attendanceCsvRoutes);
// 名札の一括印刷 (#304)（そのイベントの参加確定スタッフのみ。要認証）
api.route("/events", nameCardRoutes);
api.route("/events", cardDesignRoutes);
api.route("/events", cardDesignAssetRoutes);
api.route("/events", analyticsRoutes);
// 運営スタッフへの招待 (#339)（招待・取り消しはそのイベントのスタッフのみ。要認証）
api.route("/events", eventStaffInviteRoutes);
// 共催コミュニティ (#625)（申請・取り下げはそのイベントの管理者のみ。要認証。承諾は /communities 側）
api.route("/events", eventCohostRoutes);
// Discord / Slack 通知（そのイベントの運営のみ。docs/webhooks.md）
api.route("/events", eventWebhookRoutes);
api.route("/events", eventAccessInviteRoutes);
api.route("/me/event-invites", myEventInviteRoutes);
api.route("/me/event-access", myEventAccessRoutes);
// 招待された本人の受け取り口 (#339)。requireAuth 付きの meRoutes より先に登録する
api.route("/me/staff-invites", myStaffInviteRoutes);
// 退会の取り消し（復帰） (#250)。猶予期間中は requireAuth が通らないため、
// requireAuth 付きの meRoutes より先に登録する
api.post("/me/restore", postRestoreAccount);
api.route("/me", meRoutes);
// 公開: プロフィールカードPNG（認証不要。OGクローラ用。要認証の /users ルートより先に登録） (#193)
api.get("/users/:id/card-image", getUserCardImage);
// 公開: ユーザーアイコン（認証不要。未ログインでも見える一覧に出る。要認証の /users ルートより先に登録） (#312)
api.get("/users/:id/avatar", getUserAvatarImage);
// フォロー（要認証）
api.route("/users", followRoutes);
// QRの発行・読み取り・取り消し (#330)（要認証）
api.route("/meet", meetScanRoutes);
api.route("/inquiries", inquiryRoutes);
api.route("/admin/inquiries", adminInquiryRoutes);
api.route("/admin/run-reminders", adminReminderRoutes);
// 退会猶予期間 (#250) の完全削除の手動実行（staging 検証用。app admin のみ）
api.route("/admin/run-purge-deleted", adminPurgeDeletedRoutes);
// 一斉連絡 (#172) のメール送信待ちの消化の手動実行（staging 検証用。app admin のみ）
api.route("/admin/run-broadcast-emails", adminBroadcastEmailRoutes);
// 予約公開の手動実行（staging 検証用。app admin のみ） (D-EVENT-SCHEDULED-PUBLISH)
api.route("/admin/run-scheduled-publish", adminScheduledPublishRoutes);
// 異常行動の検知バッチの手動実行（staging 検証用。app admin のみ） (#259)
api.route("/admin/run-detect-abuse", adminRunDetectAbuseRoutes);
// GitHub Actions のスケジュール実行から叩く（Workers Free は cron 上限のため #129）。
// CRON_SECRET 未設定なら閉じたまま（404）。
// 未設定なら null、鍵違いなら Response を返す
function checkCronKey(c: Context): Response | null {
  const secret = env.cronSecret;
  if (!secret) return c.json({ error: "not_found" }, 404);
  const given = c.req.header("x-cron-key") ?? "";
  // 長さ非依存の単純比較で十分（総当たりはレート的に非現実的だが一応固定時間で）
  let diff = given.length === secret.length ? 0 : 1;
  for (let i = 0; i < Math.min(given.length, secret.length); i++) {
    diff |= given.charCodeAt(i) ^ secret.charCodeAt(i);
  }
  if (diff !== 0) return c.json({ error: "forbidden" }, 403);
  return null;
}

api.post("/cron/reminders", async (c) => {
  const denied = checkCronKey(c);
  if (denied) return denied;
  const sent = await sendEventReminders();
  return c.json({ sent });
});

// 一斉連絡 (#172) のメール送信待ちを消化する。数分おきの実行
// （.github/workflows/broadcast-emails.yml）。
// 1回で送れるのは1リクエストのメール送信予算ぶんまでで、残りは次の実行が拾う
api.post("/cron/broadcast-emails", async (c) => {
  const denied = checkCronKey(c);
  if (denied) return denied;
  return c.json(await drainBroadcastEmails());
});

// 退会猶予期間 (#250) を過ぎたアカウントの完全削除。日次実行
// （.github/workflows/purge-deleted.yml）
api.post("/cron/purge-deleted", async (c) => {
  const denied = checkCronKey(c);
  if (denied) return denied;
  return c.json(await purgeDeletedAccounts());
});

// 異常行動の検知 (#259 PR2)。日次実行（.github/workflows/detect-abuse.yml）
api.post("/cron/detect-abuse", async (c) => {
  const denied = checkCronKey(c);
  if (denied) return denied;
  return c.json(await detectAbuse());
});
api.route("/admin/stats", adminStatsRoutes);
// 運営ダッシュボード: サービス全体のKPI（app admin のみ） (#257)
api.route("/admin/kpi", adminKpiRoutes);
// 運営ダッシュボード: 注目のユーザー/コミュニティ（app admin のみ） (#259 PR1)
api.route("/admin/trending", adminTrendingRoutes);
// アプリ全体の運用設定（チャットリレー等。app admin のみ） (#199)
api.route("/admin/settings", adminSettingsRoutes);
// アプリの運用者（管理者）の一覧・追加・削除（app admin のみ。docs/app-operators.md）
api.route("/admin/operators", adminOperatorRoutes);
// 重要操作の監査ログ（app admin のみ） (#248)
api.route("/admin/audit-logs", adminAuditRoutes);
// 異常行動の「要確認」リスト（app admin のみ） (#259)
api.route("/admin/abuse-flags", adminAbuseRoutes);
// イベント内コンテンツの非表示・復元（app admin のみ） (#278)。
// イベントのスタッフによる削除 (#275) とは別系統
api.route("/admin/moderation", adminModerationRoutes);
api.route("/notifications", notificationRoutes);
// 公開: コミュニティ画像（認証不要。communityRoutes(要認証) より先に登録）
api.get("/communities/:id/icon", getCommunityImage("icon"));
api.get("/communities/:id/banner", getCommunityImage("banner"));
api.route("/communities", communityRoutes);
// 公開: スライド画像（認証不要。deckRoutes より先に登録）
api.get("/decks/:id/images/:imageId", getDeckImage);
api.get("/decks/:id/og-image", getDeckOgImage);
api.route("/decks", deckRoutes);
// AI エージェントの入口 (docs/agent-deck-token.md)。Bearer evd_ だけを読み、Cookie は見ない
api.route("/agent", deckAgentRoutes);
// 公開: 配信シーン画像（認証不要。liveSetRoutes より先に登録）
api.get("/live-sets/:id/images/:imageId", getLiveSetImage);
// 配信セット（配信画面ツール。要認証）
api.route("/live-sets", liveSetRoutes);
// 公開: BGM音声（bgmRoutes より先に登録）
api.get("/bgm/:id/audio", getBgmAudio);
api.route("/bgm", bgmRoutes);

/**
 * staging ゲート用の無地HTML。サービス名・環境名などは出さず、
 * 中身を悟られないよう最小限のサインインのみ表示する。
 * Nostr は SPA に入れないと NIP-07 を呼べないため、ここに直接ボタンを置く。
 * Bluesky (#381) はハンドルが要るので入力欄を1つ添える。**素の form の GET** で
 * 済むため、ここに JavaScript は増やさない。
 */
function stagingGateHtml(lang: AppLanguage): string {
  // 文言はブラウザの言語 (#352)。ログイン前なので宛先の設定は無い
  const signIn = (provider: string) => escapeHtml(noticeText(lang, "gateSignInWith", { provider }));
  // script の中は JSON の文字列として埋める（引用符・山括弧で壊れないように）
  const js = (key: NoticeKey) => JSON.stringify(noticeText(lang, key)).replace(/</g, "\\u003c");
  const buttons = PROVIDERS.filter(providerConfigured)
    .map(
      (p) =>
        `<a class="btn" href="/api/auth/${p}/login">${signIn(p)}</a>`,
    )
    .join("");
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in</title>
<meta name="robots" content="noindex, nofollow">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0E1426;color:#94A3B8;font-family:system-ui,sans-serif}
.card{text-align:center;padding:40px}
p{color:#94A3B8}
.btns{display:flex;flex-direction:column;gap:12px}
.btn{display:inline-block;background:#334155;color:#E2E8F0;text-decoration:none;padding:12px 28px;border-radius:10px;font-weight:600;text-transform:capitalize;border:0;font-size:1rem;font-family:inherit;cursor:pointer}
.handle{background:#1E293B;color:#E2E8F0;border:1px solid #334155;border-radius:10px;padding:12px;font-size:1rem;font-family:inherit;width:100%;box-sizing:border-box}
#nostr-err{color:#FCA5A5;font-size:.85rem;margin-top:12px}</style>
</head><body><div class="card"><div class="btns">${buttons}<button class="btn" id="nostr">${signIn("nostr")}</button>
<form class="btns" method="get" action="/api/auth/bluesky/login"><input class="handle" type="text" name="handle" placeholder="yourname.bsky.social" autocapitalize="none" autocorrect="off" spellcheck="false" required><button class="btn" type="submit">${signIn("bluesky")}</button></form></div><div id="nostr-err"></div></div>
<script>
document.getElementById("nostr").onclick = async () => {
  const err = document.getElementById("nostr-err");
  err.textContent = "";
  try {
    if (!window.nostr) { err.textContent = ${js("gateNostrMissing")}; return; }
    const { challenge } = await (await fetch("/api/auth/nostr/challenge")).json();
    const event = await window.nostr.signEvent({
      kind: 22242,
      created_at: Math.floor(Date.now() / 1000),
      tags: [["relay", location.origin], ["challenge", challenge]],
      content: ${JSON.stringify(translations[lang].login.signEventContent).replace(/</g, "\\u003c")},
    });
    const r = await fetch("/api/auth/nostr/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ event }),
    });
    if (!r.ok) { err.textContent = ${js("gateSignInFailed")}; return; }
    location.reload();
  } catch { err.textContent = ${js("gateSignInFailed")}; }
};
</script></body></html>`;
}

/** ルーターの実体。認証境界の検査（test/auth-boundary.test.ts）が
 * 登録済みルートを1本ずつ歩くために公開している。配信の入口は default export */
export const app = new Hono();

// 全レスポンスに基本セキュリティヘッダを付与（MIMEスニッフ抑止・クリックジャッキング防止）
app.use("*", async (c, next) => {
  await next();
  if (c.req.method === "DELETE" && /^\/api\/events\/[^/]+\/access$/.test(c.req.path)) eventResponseHeaders(c, true);
  const set = (h: Headers) => {
    h.set("X-Content-Type-Options", "nosniff");
    h.set("X-Frame-Options", "DENY");
    if (!h.has("Referrer-Policy")) h.set("Referrer-Policy", "strict-origin-when-cross-origin");
  };
  try {
    set(c.res.headers);
  } catch {
    // ASSETS 由来のイミュータブルなヘッダは複製してから付与
    c.res = new Response(c.res.body, c.res);
    set(c.res.headers);
  }
});

// staging: ログイン必須ゲート（匿名には中身を見せない。OAuth と health は通す）
app.use("*", async (c, next) => {
  if (!env.isStaging) return next();
  const path = new URL(c.req.url).pathname;
  // メール配信停止はメールクライアントから未ログインで開かれるため通す (#126)。
  // メール内の画像（ロゴ・イベント画像）もメールクライアントは未ログインのため通す。
  // 画像バイナリのみで、イベント情報のJSONはゲート対象のまま。
  // アイコンは #312 で認証なしの配信に変えたので、その挙動を staging でも
  // 未ログインのまま確かめられるよう同じく通す (#320)
  if (
    path.startsWith("/api/auth/") ||
    path === "/api/health" ||
    path === "/api/email/unsubscribe" ||
    path === "/logo-email.png" ||
    // AI エージェント (docs/agent-deck-token.md) は Cookie を持たない。入口はトークンで
    // 認証され、仕様書は静的な説明だけなので通す
    path.startsWith("/api/agent/") ||
    path === "/deck-import/agent.md" ||
    path === "/deck-import/v2/spec.md" ||
    path === "/deck-import/v2/schema.json" ||
    /^\/api\/events\/[0-9a-f-]{36}\/image$/.test(path) ||
    /^\/api\/users\/[0-9a-f-]{36}\/card-image$/.test(path) ||
    /^\/api\/users\/[0-9a-f-]{36}\/avatar$/.test(path)
  )
    return next();
  const user = await currentUser(c);
  if (user) return next();
  // 退会申請中 (#250) は currentUser が null になるが、復帰フローに辿り着けないと
  // staging で復帰を試せない。有効なセッションを持つ以上ゲートは通す
  // （猶予期間中にできる操作は復帰のみで、これは各ルート側で制限している）
  if (await pendingDeletionUser(c)) return next();
  if (path.startsWith("/api/")) {
    return c.json({ error: "staging_login_required" }, 403);
  }
  return c.html(stagingGateHtml(requestLanguage(c.req.header("accept-language"))), 403);
});

app.route("/api", api);

const escapeHtml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** ページタイトルと og:site_name に使うサイト名 (#676) */
const SITE_NAME = "events lab";
/** 個別ページの <title>。区切りはプロフィールの og:title と同じ「 ・ 」 */
const pageTitle = (name: string) => `${name} ・ ${SITE_NAME}`;
/** index.html の既定 <title> を差し替える（題名の `$` を置換パターンとして解釈させないよう関数で渡す） */
const replaceTitle = (html: string, title: string) =>
  html.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>`);

/** ASSETS バインディングから index.html を取得 */
async function loadIndexHtml(reqUrl: string): Promise<string> {
  const res = await getAssets().fetch(
    new Request(new URL("/index.html", reqUrl)),
  );
  return res.text();
}

/** index.html の既定 OG・twitter を取り除き、そのページの OG を入れる（イベント・たまご・プロフィール・スライド共通）。
 * 値はここでエスケープする */
function injectOg(
  html: string,
  og: { pageTitle: string; title: string; description: string; url: string; image: string; card: "summary" | "summary_large_image" },
): string {
  const tags = [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${escapeHtml(og.title)}" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:description" content="${escapeHtml(og.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(og.url)}" />`,
    `<meta property="og:image" content="${escapeHtml(og.image)}" />`,
    `<meta name="twitter:card" content="${og.card}" />`,
  ];
  const cleaned = replaceTitle(html, og.pageTitle)
    .replace(/\s*<meta property="og:[^>]*>/g, "")
    .replace(/\s*<meta name="twitter:[^>]*>/g, "");
  return cleaned.replace("</head>", `${tags.join("\n")}\n</head>`);
}

/** /events/:id 用に OG メタを注入した HTML を返す（クローラ向け） */
function injectEventOg(html: string, event: Event): string {
  return injectOg(html, {
    pageTitle: pageTitle(event.title),
    title: event.title,
    description: (event.description || "").slice(0, 200),
    url: `${env.appBaseUrl}/events/${event.id}`,
    // 画像なしイベントは既定OG画像にフォールバック
    image: event.imageUpdatedAt
      ? `${env.appBaseUrl}/api/events/${event.id}/image?v=${event.imageUpdatedAt}`
      : `${env.appBaseUrl}/og-default.png`,
    card: "summary_large_image",
  });
}

// Ordinary SPA routes must precede the event-id pattern.
for (const path of ["/events/upcoming", "/events/new"])
  app.get(path, async (c) => c.html(await loadIndexHtml(c.req.url)));

// Direct HTML and child SPA routes obey the same access gate; nonpublic OG is always generic.
for (const path of ["/events/:id", "/events/:id/*", "/e/:slug"]) {
  app.get(path, async (c) => {
    const event = c.req.param("slug") ? await eventsRepo.findBySlug(c.req.param("slug")!) : await eventsRepo.findById(c.req.param("id")!);
    eventResponseHeaders(c, !event || event.visibility !== "public");
    let html = await loadIndexHtml(c.req.url);
    if (!event || event.visibility !== "public") html=html.replace("</head>",'<meta name="robots" content="noindex,nofollow,noarchive" /></head>');
    if (!event || !(await canViewEvent(event,await currentUser(c)))) return c.html(html,404);
    return c.html(event.visibility === "public" && event.status === "published" ? injectEventOg(html,event) : html);
  });
}

app.get("/s/:token", async (c) => {
  eventResponseHeaders(c,true);
  const survey=await eventPreSurveyRepo.findByToken(c.req.param("token"));
  const html=(await loadIndexHtml(c.req.url)).replace("</head>",'<meta name="robots" content="noindex,nofollow,noarchive" /></head>');
  return c.html(html,survey ? 200 : 404);
});

/** たまご用の OG メタ注入。メンバー限定はタイトルを漏らさないため注入しない */
function injectRequestOg(html: string, req: EventRequestOg): string {
  return injectOg(html, {
    pageTitle: pageTitle(`🥚 ${req.title}`),
    title: `🥚 ${req.title}`,
    description: `「あったらいいな」に賛同や開催宣言をしよう ／ ${(req.description || "").slice(0, 150)}`,
    url: `${env.appBaseUrl}/requests/${req.id}`,
    image: `${env.appBaseUrl}/og-default.png`,
    card: "summary",
  });
}
interface EventRequestOg {
  id: string;
  title: string;
  description: string;
  membersOnly: boolean;
}

// /requests/:id（たまご詳細）に OG メタを注入
app.get("/requests/:id", async (c) => {
  const html = await loadIndexHtml(c.req.url);
  const req = await eventRequestsRepo.findById(c.req.param("id"));
  if (req && !req.membersOnly) {
    return c.html(injectRequestOg(html, req));
  }
  return c.html(html);
});

// /r/:slug（たまごの短いシェアURL）にも OG メタを注入
app.get("/r/:slug", async (c) => {
  const html = await loadIndexHtml(c.req.url);
  const req = await eventRequestsRepo.findBySlug(c.req.param("slug"));
  if (req && !req.membersOnly) {
    return c.html(injectRequestOg(html, req));
  }
  return c.html(html);
});

/** プロフィール用の OG メタ注入 (#193)。
 * カードPNGが生成済みなら大きなカード画像、なければ既定OG画像を出す */
function injectProfileOg(
  html: string,
  user: User,
  summary: string,
): string {
  const name = pageTitle(user.globalName ?? user.username);
  return injectOg(html, {
    pageTitle: name,
    title: name,
    description: summary,
    // スペース入りハンドル (#236) でも有効なURLになるようエンコードする
    url: `${env.appBaseUrl}/users/${encodeURIComponent(user.username)}`,
    image: /^[0-9a-f]{32}$/.test(user.cardImageGeneration ?? "") && user.cardImageUpdatedAt
      ? `${env.appBaseUrl}/api/users/${user.id}/card-image?${
          user.cardImageKey ? `k=${user.cardImageKey}&` : ""
        }g=${user.cardImageGeneration}&v=${user.cardImageUpdatedAt}`
      : `${env.appBaseUrl}/og-default.png`,
    // カードPNGは 2148x1300 の横長なので large card。既定画像は通常カード
    card: user.cardImageUpdatedAt ? "summary_large_image" : "summary",
  });
}

/** スライド（/d/:slug）の OG（docs/slide-editor.md「共有リンクと OG 画像」）。スライドは slug を知っていれば
 * 誰でも見られる（公開ビューア）ので、題名と OG 画像（1枚目）を出す。OG 画像がまだ無いデッキは既定画像 */
function injectDeckOg(html: string, deck: Deck): string {
  return injectOg(html, {
    pageTitle: pageTitle(deck.title || "Untitled"),
    title: deck.title || "Untitled",
    // 枚数は出さない（オーナー 2026-11-29「スライドの枚数の情報は要らない」）
    description: "events lab のスライド",
    url: `${env.appBaseUrl}/d/${encodeURIComponent(deck.slug)}`,
    image: deck.ogImageVersion
      ? `${env.appBaseUrl}/api/decks/${deck.id}/og-image?v=${deck.ogImageVersion}`
      : `${env.appBaseUrl}/og-default.png`,
    card: deck.ogImageVersion ? "summary_large_image" : "summary",
  });
}

app.get("/d/:slug", async (c) => {
  const html = await loadIndexHtml(c.req.url);
  const deck = await decksRepo.findBySlug(c.req.param("slug"));
  return c.html(deck ? injectDeckOg(html, deck) : html);
});

// /users/:handle（公開プロフィール）に OG メタを注入 (#193)
app.get("/users/:handle", async (c) => {
  c.header("Cache-Control", "private, no-store");
  const html = await loadIndexHtml(c.req.url);
  const handle = c.req.param("handle");
  // 公開プロフィールAPIと同じ解決順: username 優先、UUID直指定も後方互換で許可
  const user =
    (await usersRepo.findByUsername(handle)) ??
    (await usersRepo.findById(handle));
  if (!user) return c.html(html); // 存在しないユーザーは素の SPA HTML
  // 実績サマリー（有効イベント基準）。1クエリで済む statsForUser のみ使う
  const stats = await gamificationRepo.statsForUser(user.id, Date.now());
  const current = await usersRepo.findById(user.id);
  if (!current || current.cardImageGeneration !== user.cardImageGeneration) return c.html(html);
  const level = gamificationFromStats(stats).level;
  const summary = `Lv.${level} ・ 主催${stats.hosted} ・ 登壇${stats.spoken} ・ 参加${stats.attendedQualifying}`;
  return c.html(injectProfileOg(html, user, summary));
});

// 公開イベントのフィード（RSS / JSON Feed / iCal。フィルタはクエリ）
app.get("/feed/events.rss", feedRss);
app.get("/feed/events.json", feedJson);
app.get("/feed/events.ics", feedIcs);
// イベントのたまごのフィード (#51)
app.get("/feed/requests.rss", feedRequestsRss);
app.get("/feed/requests.json", feedRequestsJson);

// llms.txt: 静的配信だと .txt に charset が付かず iOS Safari で日本語が文字化けするため、
// charset=utf-8 を明示して返す（中身はアセットから取得）
app.get("/llms.txt", async (c) => {
  const res = await getAssets().fetch(
    new Request(new URL("/llms.txt", c.req.url)),
  );
  const body = await res.text();
  return c.body(body, res.status as 200, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "public, max-age=300",
  });
});

// Safari が .md の UTF-8 を誤判定しないよう、実際の仕様アセットの MIME に charset を付ける。
for (const specPath of ["/deck-import/v1/spec.md", "/deck-import/agent.md"]) app.get(specPath, async (c) => {
  const res = await getAssets().fetch(c.req.raw);
  const contentType = res.headers.get("Content-Type");
  if (!res.ok || !contentType || !/^text\/(?:markdown|plain)(?:\s*;|\s*$)/i.test(contentType)) {
    return res;
  }
  const headers = new Headers(res.headers);
  headers.set("Content-Type", `${contentType.split(";")[0].trim()}; charset=utf-8`);
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
});

// The bundled introduction has production URLs at rest. Only its eight exact
// first-party illustrations change origin for authenticated staging previews.
const introNames = ["journey", "publish", "calendar", "crew", "checkin", "stage", "awards", "stream"];
const introOrigin = "https://events.kojira.io";
// Exact reviewed bundle: do not serve an unreviewed revision or silently remap it.
const introSha256 = "f810e4d9493004db024cd91f649d32e2a0598465a6ebfe0013598467bfbab109";
app.get("/deck-import/v2/sample-events-lab-intro.json", async (c) => {
  const failure = () => c.json({ error: "sample_unavailable" }, 503, { "Cache-Control": "no-store" });
  const asset = await getAssets().fetch(c.req.raw);
  if (!asset.ok || !/^application\/json(?:\s*;|\s*$)/i.test(asset.headers.get("Content-Type") ?? "")) return failure();
  const raw = await asset.text();
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw))), (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (digest !== introSha256) return failure();
  let sample: unknown;
  try { sample = JSON.parse(raw); } catch { return failure(); }
  if (!sample || typeof sample !== "object" || !("slides" in sample) || !Array.isArray(sample.slides) || sample.slides.length !== 10) return failure();
  const slides = sample.slides as Array<{ elements?: Array<{ type?: string; src?: string }> }>;
  const expected = ["/og-default.png", ...introNames.map((name) => `/deck-import/v2/intro-${name}.png`), "/icon-512.png"];
  const images = slides.flatMap((slide) => slide.elements?.filter((el) => el.type === "image-url") ?? []);
  if (images.length !== expected.length || images.some((el, i) => el.src !== introOrigin + expected[i]) ||
      slides.flatMap((slide) => slide.elements ?? []).filter((el) => el.type === "image-placeholder").length !== 1 ||
      (sample as { format?: string; version?: number }).format !== "events-lab-deck" || (sample as { version?: number }).version !== 2) return failure();
  if (env.isStaging) for (let i = 0; i < introNames.length; i++) images[i + 1].src = env.appBaseUrl + expected[i + 1];
  return c.body(JSON.stringify(sample), 200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
});

// それ以外（静的アセット & SPA ルート）は ASSETS から配信
app.all("*", (c) => getAssets().fetch(c.req.raw));

export default {
  async fetch(
    request: Request,
    workerEnv: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    // バインディングをリクエスト先頭で束ねる（getDb/getBucket/env が参照）。
    // 実行文脈はこのリクエストの中だけに閉じ込める。並行リクエストと混ざると
    // メール送信等の背景処理が他のリクエストの ctx に付いてしまう (#317)
    bindEnv(workerEnv);
    return runWithExecutionContext(ctx, () =>
      app.fetch(request, workerEnv, ctx),
    );
  },

  // cron（毎日 UTC 0:00 = JST 9:00）: 前日リマインダーメール (#126)
  async scheduled(
    _controller: ScheduledController,
    workerEnv: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    bindEnv(workerEnv);
    // staging はDBが本番コピーになり得るため cron 送信しない（二重送信防止）。
    // staging での動作確認は POST /api/admin/run-reminders を使う
    if (env.isStaging) return;
    // cron も自分の実行文脈を張る。張らないと中の deferBackground が
    // 文脈なしで await に落ち、リマインダー送信がレスポンス外へ逃げられない (#317)
    ctx.waitUntil(runWithExecutionContext(ctx, () => sendEventReminders()));
  },
} satisfies ExportedHandler<Env>;

/**
 * 共用の定期実行 Worker（cron-hub。別リポジトリ kojira/cron-hub）から Service Binding で
 * 呼ばれる口 (D-EVENT-SCHEDULED-PUBLISH 設計 §3.5)。公開の HTTP には出ないので、
 * x-cron-key のような秘密は要らない。cron-hub が呼ぶのは本番の eventer だけ
 * （staging は POST /api/admin/run-scheduled-publish で確かめる）
 */
export class CronEntrypoint extends WorkerEntrypoint<Env> {
  /** 30分ごと（毎時0分・30分）。予約公開の時刻を過ぎた下書きを公開し、手動公開と同じ通知を1回だけ送る */
  async publishDueEvents(): Promise<{ published: string[] }> {
    bindEnv(this.env);
    return runWithExecutionContext(this.ctx, () => publishDueEvents());
  }
}
