# events lab

**募集から配信まで全部やる、イベント運営ツール。**

events lab は、アイディアソン／ハッカソンに限らず、あらゆるイベントの告知・参加募集・日程調整・当日の進行・採点・表彰までを一つで回せるイベント運営プラットフォームです。将来的には「会場を提供したい人」と「イベントを開きたい人」をつなぐマッチングの拡充、参加履歴をまとめたポートフォリオ、ネイティブアプリまでを目指します。

公開URL: https://events.kojira.io

## コンセプト

- **イベント運営のワンストップ化** — 募集から進行・採点・表彰まで分断なく。
- **種類を問わない** — ハッカソンに限らず、勉強会・交流会・コンテストなど汎用的に。
- **当日がいちばん楽しい** — プレゼン・採点・集計・表彰をリアルタイム演出付きで。
- **続けるほど価値が貯まる** — 参加・運営の履歴や受賞がポートフォリオ／実績になる。

## 技術スタック

- フロント: React + Vite + MUI（TypeScript）
- バックエンド: Hono on **Cloudflare Workers**（単一 Worker が SPA 配信・OG 注入・API を担当）
- DB: **Cloudflare D1**（SQLite）+ 自前の薄いリポジトリ層 ／ 画像・動画: **R2**
- 認証: Discord / Google / GitHub / X OAuth2 + **Bluesky (OAuth)** + **Nostr**（NIP-07 拡張・署名アプリ NIP-46 / NIP-55・bunker:// の URI。複数連携可）、セッション Cookie
- リアルタイム: 定期の取り直し（ポーリング）はしない。状態が変わったときにサーバーが Nostr の ephemeral イベントで合図を送り、開いている画面が取り直す（ビンゴは合図に番号と人数を載せる）。[docs/event-signal.md](docs/event-signal.md)
- デプロイ: GitHub Actions（`staging` / `production` ブランチへの push で cf deploy）
- モノレポ: pnpm workspace（`apps/web` / `apps/server` / `packages/shared`）、TypeScript 7

デザインルールは `DESIGN.md`。全体設計と機能ごとの設計は[設計ドキュメント](#設計ドキュメント)を参照。

## ロードマップ / 実装状況

### ✅ 実装済み

#### アカウント・認証

- [x] ログイン（Discord / Google / GitHub / X / Bluesky / Nostr NIP-07。複数連携・連携解除・引き取り）
- [x] マイページ・アカウント設定（ログイン方法の連携管理・ハンドル変更）
- [x] 公開ユーザープロフィール（`/users/:id`。タブ分け・メディア一覧・プロフィールカード `/users/:id/card`）
- [x] 多言語対応（日本語・英語。お知らせとメールは受け取る人の言語で送る。[docs/i18n-notices.md](docs/i18n-notices.md)）

#### イベント運営

- [x] イベントの作成・編集・削除・複製、下書き／公開、Markdown 説明文
- [x] 公開範囲（公開・限定公開・招待限定。[docs/private-events.md](docs/private-events.md)）と予約公開（[docs/event-scheduled-publish.md](docs/event-scheduled-publish.md)）
- [x] イベント画像のアップロード（OG サイズにクロップ・WebP 保存）と OG メタ注入、短いシェア URL（`/e/:slug`）
- [x] 公開トップ：開催中・開催予定・日程調整中・過去イベントの一覧（未ログイン閲覧可）、RSS / JSON Feed / iCalendar 配信
- [x] **日程調整**（候補日に○△×で回答、参加最多ハイライト、曜日・日本の祝日表示、確定で開催日時に反映＋回答者へ通知、確定後の結果表示は主催者がオンオフ可）
- [x] 参加登録・解除、参加者一覧、参加枠（複数枠・定員・先着順／抽選・抽選日時・手動当落。申込者を選んでまとめて当選にできる）、キャンセル待ちの自動繰り上げ（先着枠）、運営による「キャンセル扱い」（[docs/attendance-staff-cancel.md](docs/attendance-staff-cancel.md)）
- [x] **開催前アンケート**（トークン URL `/s/:token` で回答、表ビュー・CSV・日毎アクセス数、[docs/pre-event-survey.md](docs/pre-event-survey.md)）
- [x] 参加アンケート（参加申込時に回答・後から編集可。回答は参加者名簿の CSV に含まれる）
- [x] タイムテーブル（当日の進行表。参加者向け表示と編集。広い画面は縦のタイムライン：[docs/timetable-timeline.md](docs/timetable-timeline.md)）
- [x] 発表資料（参加確定の人が各自出せる。飛び込みLTも。運営はタイムテーブルの枠に付けられる。コマに紐付けたスライドも並ぶ：[docs/talk-materials.md](docs/talk-materials.md)）
- [x] イベントごとのロール（参加者／スタッフ／審査員／観覧者）＋アプリ運営管理者
- [x] 採点項目の管理、採点（参加者全員が採点可・自己採点の制限・修正可）
- [x] 集計プレビュー・採点進捗・締切、進行モード（通常／プレゼン／集計／表彰）
- [x] 表彰設定（ランキング賞・特別枠の CRUD・並べ替え・受賞者割当）と表彰式演出
- [x] 成果物の登録（プレゼン資料 URL・ソースコード URL）
- [x] チーム参加（運営がチームとリーダーを決め、参加者が選ぶ。チーム単位の採点・成果物・スライドの同時編集。[docs/team-participation.md](docs/team-participation.md)）
- [x] 発表画面とスライドの連動（発表者のページめくりを全員に同期。[docs/contest-organizer-ux.md](docs/contest-organizer-ux.md)）
- [x] 共催（他のコミュニティを共催に招く。[docs/event-cohost.md](docs/event-cohost.md)）
- [x] Discord / Slack への通知（コミュニティ・イベントごとの Webhook。[docs/webhooks.md](docs/webhooks.md)）
- [x] 「イベントのたまご」（あったらいいな投稿→賛同→イベントに孵化。短い URL `/r/:slug`）

#### 参加者体験

- [x] チェックイン（QR コードで当日受付）
- [x] 出会いの記録（QR を見せ合って交流を記録・XP 獲得）と出会いランキングのリアルタイム投影（名前入り／目隠しで運営が1人ずつ明かす／匿名。[docs/meet-ranking.md](docs/meet-ranking.md)）
- [x] **景品**（達成条件クリアで引き換え、スタッフの引き換えデスク、[docs/meet-prizes.md](docs/meet-prizes.md)）
- [x] **数字ビンゴ**（参加者カード・スタッフの抽選コントロール・投影画面、[docs/bingo.md](docs/bingo.md)）と成績履歴・受け取りログ（[docs/bingo-history.md](docs/bingo-history.md)）
- [x] アチーブメント（XP・レベル・バッジ、プロフィールの参加実績）
- [x] 写真・動画の投稿（イベントギャラリー。動画はブラウザ内エンコード）
- [x] 新規写真・動画ポスターのサムネイル: ブラウザで中央320×320pxの別画像を作り、イベント一覧で配信。拡大時は本体（[設計](docs/gallery-thumbnails.md)）。既存メディアの再生成は[staging準備・検証手順](docs/gallery-thumbnail-backfill.md)を参照（書き込みは独立レビュー後）。
- [x] アプリ内通知（抽選結果・繰り上げ・受賞・問い合わせ・日程確定）。受け取ったお知らせは一覧ページで読み直せる（本文全文・既読／未読・ページ送り）
- [x] 問い合わせ（ユーザー⇔運営のスレッド）。イベントの運営から参加者・登壇者に個別に連絡もできる（返信はスレッドに届き、メールと Discord / Slack でも知らせる。[docs/staff-contact.md](docs/staff-contact.md)）

#### 会場・配信

- [x] 会場登録・会場一覧（会場提供者が登録し、主催者とオファーでつながる）
- [x] イベントからの「会場を探しています」掲載とオファーのやりとり
- [x] スライド（デッキ）の作成・編集・公開（`/d/:slug`。画像・テキスト配置）
- [x] スライドを PDF から取り込む（見た目そのまま／文字を直せる形を選べる。Keynote・PowerPoint は PDF に書き出してから。[docs/slide-editor.md](docs/slide-editor.md) §3.3.1）
- [x] スライドを AI エージェントに書いてもらう・作成済みのスライドを直してもらう（一時トークン。直したあと「AIの変更を取り消す」で戻せる。[docs/agent-deck-token.md](docs/agent-deck-token.md)）
- [x] 配信セットと配信画面（OBS がウィンドウキャプチャする完成画面・配信コントロール・BGM）
- [x] 配信画面から手元の中継アプリ（[eventslab-relay](https://github.com/428lab/eventslab-relay)）経由で YouTube に配信（OBS なし・ハードウェアエンコード・配信キーは手で入れる。[docs/browser-live-stream.md](docs/browser-live-stream.md)）
- [x] イベントチャット（Nostr リレー経由。投影画面あり）

#### スタッフ運用

- [x] スタッフ招待、スタッフ用チャット（暗号化。[docs/staff-chat.md](docs/staff-chat.md)）
- [x] スタッフ用タイムライン（準備・片付け・裏方トラック。[docs/staff-timeline.md](docs/staff-timeline.md)）
- [x] 役割タグと持ち場の割り当て（時間帯 × 役割 × 人数。[docs/staff-roles.md](docs/staff-roles.md)）
- [x] TODO リストとガントチャート（準備の段取り。[docs/staff-todo.md](docs/staff-todo.md)）
- [x] **一斉連絡**（スタッフが区分を選んで参加者へお知らせ。アプリ内通知は即時、メールは順次送信。送信状況と履歴はスタッフのみ閲覧）
- [x] 名札印刷、参加者名簿の CSV 出力
- [x] 割り勘（費用精算。[docs/warikan.md](docs/warikan.md)）

#### ソーシャル・コミュニティ

- [x] フォロー、いいね、イベントコメント、Q&A
- [x] コミュニティ（`/c/:slug`。アイコン／バナー、所属イベント一覧、メンバー一覧、KPI）

#### 管理者・運営基盤

- [x] 管理者ページ（統計・KPI・トレンド・設定・監査ログ・不正利用対策・モデレーション・問い合わせ対応）
- [x] メール通知（Resend）と前日リマインダー、閲覧数の計測（後述）
- [x] staging 環境（ログイン必須ゲート）と CI/CD、セキュリティ強化一式

### 🚧 これから

- [ ] YouTube 連携（Google アカウントで配信の予約・配信キーの受け取り・開始と終了・チャット。#11、設計 PR #702）
- [ ] リモート視聴・観覧モードまで events lab 内で完結
- [ ] ネイティブアプリ（iOS / Android）

## 開発

```bash
pnpm install
cp .dev.vars.example .dev.vars   # ローカルの環境変数（.dev.vars は gitignore 済）
pnpm migrate:local               # 初回とスキーマ更新時（リポジトリ直下で実行）
pnpm dev   # web: vite (127.0.0.1:4280) + API: wrangler dev (:8787、vite が /api を proxy)
```

- ローカルの環境変数はリポジトリ直下の `.dev.vars`。`ENVIRONMENT=development` にすると開発用ログイン（dev-login）が使える。
- シークレット（OAuth の client id / secret: Discord・Google・GitHub・X、SESSION_SECRET）は `wrangler secret put` で登録し、リポジトリには入れない。アプリ運営管理者（運用者）の最初の1人は環境変数 `ADMIN_DISCORD_IDS`（`wrangler.toml` の `[vars]` ／ ローカルは `.dev.vars`）で指定し、それ以外は管理画面の「運用設定 → 運用者」から追加する（[docs/app-operators.md](docs/app-operators.md)）。
- Bluesky ログインをローカルで試すときは、**ブラウザを `http://127.0.0.1:4280` で開く**こと（`localhost` で開くと、認可後に戻ったときに cookie のオリジンが違ってセッションが繋がらない）。シークレットの設定は不要です。詳細は `docs/bluesky-login.md` の9章。

## デプロイ

GitHub Actions（`.github/workflows/ci.yml`）がブランチ連動でデプロイします。型チェックとテストは同じワークフローで、すべての PR と main への push で走ります。
staging / production への push では、**同じコミットが main の CI で成功していれば、テストを流し直さずにすぐ配備します**（1分ほど）。main の CI がまだ動いていれば終わるまで待ち、見つからない・失敗していれば今までどおり全部のテストを流してから配備します（`.github/scripts/main-ci-gate.sh`）。

```bash
git push origin main:staging      # → staging (https://eventer-staging.kojiran.workers.dev、ログイン必須)
git push origin main:production   # → 本番 (https://events.kojira.io)。staging 確認後に実行
```

デプロイは [cf](https://github.com/cloudflare/cf)（Cloudflare のベータ CLI）で、設定はリポジトリ直下の `cloudflare.config.ts`。
環境は `--mode` で選びます（モード無しと `production` は同じ本番設定）。

```bash
pnpm run deploy:cf:staging      # cf deploy --mode staging
pnpm run deploy:cf:production   # cf deploy --mode production
```

`cloudflare.config.ts` はビルドを wrangler に任せるので、（assets のディレクトリだけを持つ）`wrangler.config.ts` と、
プロジェクトの `cf` 依存が要ります。`apps/web/dist` を先に作ってから実行してください（CI は web の build の後）。
`cf` は pnpm workspace のルートを弾くため、`pnpm-workspace.yaml` の `packages` に `"."` を入れています。
`wrangler.toml` はそのまま残していて、ローカル開発・テスト・D1 のマイグレーションは今までどおり wrangler です。

マイグレーションはデプロイ前に手動で適用します（`wrangler.toml` はリポジトリ直下のみ。**リポジトリ直下で実行**）。

```bash
npx wrangler d1 migrations apply eventer-staging --env staging --remote  # staging
npx wrangler d1 migrations apply eventer --remote                        # 本番
```

### メール通知（Resend）

メール通知（#126）は [Resend](https://resend.com) の HTTP API で送信します。

- Resend のダッシュボードで送信ドメイン `kojira.io` を検証（DNS に SPF/DKIM レコードを追加）しておく。
- API キーをシークレットとして登録する（未設定の環境ではメール送信は自動で無効になる）。

```bash
npx wrangler secret put RESEND_API_KEY                 # 本番
npx wrangler secret put RESEND_API_KEY --env staging   # staging
```

- 差出人は既定で `events lab <noreply@events.kojira.io>`（Resend で認証済みのドメインに合わせる）。変える場合は環境変数 `EMAIL_FROM` を設定。
- 前日リマインダー（#129）は GitHub Actions の定時実行
  （`.github/workflows/reminders.yml`。毎日 UTC 0:00 = JST 9:00）が
  `POST /api/cron/reminders` を叩いて送信する（Workers Free は cron トリガーが
  アカウント5個上限のため、Workers の cron ではなく GitHub Actions から叩く）。
- 一斉連絡（#172）のメールは送信待ちに積まれ、GitHub Actions の定時実行
  （`.github/workflows/broadcast-emails.yml`。5分おき）が
  `POST /api/cron/broadcast-emails` を叩いて順次送信する。1回で送れるのは
  1リクエストのメール送信予算ぶん（20通）までで、残りは次の実行が続きから送る
  （実測で約 240通/時。100人で約25分、300人で約1時間15分）。
  送信待ちが複数の連絡にまたがるときは連絡どうしで枠を分け合うので、
  大人数の連絡が別イベントの連絡を待たせ続けることはない。
  レート超過や 5xx のような一時的な失敗では再試行回数を消費せず、間隔を空けて
  丸1日ぶんまで粘る。それでも送れなかったぶんはスタッフが一斉連絡の画面から
  送り直せる（送信回数の上限は消費しない）。
  `CRON_SECRET` 未設定のリポジトリでは定時実行は呼び出さずに正常終了する。
  staging には定時実行を張らないため、動作確認は
  `POST /api/admin/run-broadcast-emails`（アプリ運営管理者のみ）で行う。

### 閲覧数の計測（WEB_ANALYTICS_TOKEN）

どのページが見られているかは、ホスティング先が提供する計測をそのまま使います（#328）。
クッキーは使わず、外部の解析サービスにも渡さず、アプリのデータベースにも書きません。

- ホスティング先のダッシュボードで Web Analytics にサイト（`events.kojira.io`）を追加し、
  発行された識別子を GitHub のリポジトリシークレット `WEB_ANALYTICS_TOKEN` に登録する。
- **ダッシュボード側の自動挿入は使わない**（アプリが計測タグを自前で入れるため、
  両方が有効だと同じ閲覧が二重に数えられる）。サイト追加時に手動でスニペットを
  入れる設定を選ぶ。
- デプロイ時のフロントのビルドで `VITE_WEB_ANALYTICS_TOKEN` として埋め込まれる。
  **未設定のリポジトリでは計測タグを読み込まない＝計測は自動で無効。**
- 識別子は本番と staging で共通（ビルドは1回）。計測は識別子ごとに受け付けるため、
  staging のアクセスも同じサイトに混ざる可能性が高い。分けて見たいときは
  ダッシュボードでホスト名（`events.kojira.io`）で絞り込む。
- 画面遷移（React Router）も計測タグ側が拾う。遷移ごとの送信をアプリに書く必要はない。
- 分かるのはページ別の閲覧数・訪問数・流入元・国・端末／ブラウザ・表示速度。
  クエリ文字列は記録されない。個別の利用者の追跡や独自イベントの計測はできない。

### イベントチャットの公式サービス鍵（NOSTR_SERVICE_KEY）

Nostr イベントチャット（#199）のチャンネル作成（kind:40）は、主催者本人が
NIP-07 で署名する場合を除き、events lab の公式サービス鍵でサーバーが署名します
（参加者個人の鍵にはチャンネルを紐付けない）。NIP-70 適用（#460）以降、
公式鍵経路はリレーへの発行までサーバー（Workers）が行い、公式鍵で NIP-42 AUTH
した接続から書き込みます（`docs/nip70-protected-chat.md`）。秘密鍵は 64 桁 hex で、
環境（本番 / staging）ごとに別の鍵をシークレットとして登録します。

```bash
npx wrangler secret put NOSTR_SERVICE_KEY                 # 本番
npx wrangler secret put NOSTR_SERVICE_KEY --env staging   # staging
```

- 鍵は `node scripts/mine-npub.mjs <prefix>` で vanity npub をマイニングして作れる
  （出力の `hexsec:` の値をそのまま登録する。`nsec` 形式は受け付けないので注意）。
- 未設定の環境ではチャンネル開設 API は 503 (`service_key_unset`) を返し、
  主催者の NIP-07 経路以外ではチャンネルを作成できない。
- チャットに使うリレーは **NIP-42（接続認証）と NIP-70（保護イベント）への
  対応が必須**（#460）。対応していないリレーは、チャンネルの開設や発言の
  書き込みを拒否する。

## 設計ドキュメント

機能ごとの設計は `docs/` にあります。各ファイル冒頭のステータス（設計のみ／実装済み）は
作成時点のもので、その後実装が進んでいる場合があります。

| ドキュメント | 内容 |
| --- | --- |
| [docs/design.md](docs/design.md) | 当初の全体設計（冒頭に現在の実装との差分あり） |
| [docs/bingo.md](docs/bingo.md) | 数字ビンゴ（参加者カード・抽選コントロール・投影・景品条件） |
| [docs/bingo-history.md](docs/bingo-history.md) | ビンゴ成績履歴と受け取りログの可視化 |
| [docs/bluesky-login.md](docs/bluesky-login.md) | Bluesky でログイン・連携（トークンは保存しない） |
| [docs/meet-prizes.md](docs/meet-prizes.md) | 景品（達成条件つきの引き換え・スタッフの引き換えデスク） |
| [docs/meet-ranking.md](docs/meet-ranking.md) | 出会いランキングのリアルタイム投影 |
| [docs/nip70-protected-chat.md](docs/nip70-protected-chat.md) | チャットの Nostr イベントへの NIP-70 適用（再放流の拒否・サーバー発行経路） |
| [docs/notification-actor.md](docs/notification-actor.md) | 通知の actor を列として持つスキーマ変更 |
| [docs/pre-event-survey.md](docs/pre-event-survey.md) | 開催前アンケート（回答ページ・管理・導線） |
| [docs/profile-tabs.md](docs/profile-tabs.md) | プロフィールのタブ化とメディアのページング／フィルタ |
| [docs/staff-chat.md](docs/staff-chat.md) | スタッフ用チャットルーム（公開前から使える・暗号化） |
| [docs/staff-roles.md](docs/staff-roles.md) | スタッフの役割タグと持ち場（時間帯 × 役割 × 人数） |
| [docs/staff-timeline.md](docs/staff-timeline.md) | スタッフ用タイムライン（準備・片付け・裏方トラック） |
| [docs/timetable-timeline.md](docs/timetable-timeline.md) | タイムテーブル（広い画面）の縦のタイムライン |
| [docs/staff-todo.md](docs/staff-todo.md) | スタッフ向け TODO リストとガントチャート |
| [docs/video-upload.md](docs/video-upload.md) | 動画投稿（ブラウザ内エンコード・Range 配信） |
| [docs/browser-live-youtube.md](docs/browser-live-youtube.md) | ブラウザから YouTube に配信する（手元の中継アプリと YouTube 連携。設計） |
| [docs/event-signal.md](docs/event-signal.md) | 開いている画面への合図（ポーリングの代わり。Nostr ephemeral） |
| [docs/nostr-signer-login.md](docs/nostr-signer-login.md) | Nostr の署名アプリでのログイン・連携（nostrconnect:// / Amber / bunker:// の URI） |
| [docs/i18n-notices.md](docs/i18n-notices.md) | お知らせとメールの言語・保存される既定の文言の言語 |
| [docs/webhooks.md](docs/webhooks.md) | コミュニティとイベントごとの Discord / Slack 通知 |
| [docs/private-events.md](docs/private-events.md) | 限定公開・招待限定イベント |
| [docs/event-cohost.md](docs/event-cohost.md) | イベントの共催コミュニティ |
| [docs/event-scheduled-publish.md](docs/event-scheduled-publish.md) | イベントの予約公開 |
| [docs/reopen-event-scheduling.md](docs/reopen-event-scheduling.md) | 確定した日程を日程調整に戻す |
| [docs/schedule-auto-registration.md](docs/schedule-auto-registration.md) | 日程確定時の自動参加登録 |
| [docs/schedule-results-collapse.md](docs/schedule-results-collapse.md) | 日程調整結果の初期折り畳み |
| [docs/event-update-datetime.md](docs/event-update-datetime.md) | イベントの部分更新と日時順 |
| [docs/event-detail-sidebar.md](docs/event-detail-sidebar.md) | イベント詳細の右列のスクロール境界 |
| [docs/contest-organizer-ux.md](docs/contest-organizer-ux.md) | イベント情報と運営管理の分離・コンテストの進行（発表・採点・表彰） |
| [docs/team-participation.md](docs/team-participation.md) | コンテストのチーム参加 |
| [docs/team-deck-live-sync.md](docs/team-deck-live-sync.md) | チームのスライドの同時編集（Nostr エフェメラル） |
| [docs/host-scoring-participation.md](docs/host-scoring-participation.md) | 主催・運営の採点対象参加 |
| [docs/awards-sync.md](docs/awards-sync.md) | 表彰の同期（廃止。event-signal に畳んだ記録） |
| [docs/attendance-staff-cancel.md](docs/attendance-staff-cancel.md) | 運営による「キャンセル扱い」（無断欠席にしない） |
| [docs/staff-contact.md](docs/staff-contact.md) | 運営から参加者・登壇者へ個別に連絡する（運営から始める問い合わせ） |
| [docs/staff-slot-assignment.md](docs/staff-slot-assignment.md) | スタッフを参加枠に並べる・運営が割り当てる枠 |
| [docs/warikan.md](docs/warikan.md) | イベントの割り勘（費用精算） |
| [docs/survey-no-photo.md](docs/survey-no-photo.md) | 写真NGのアンケートプリセットと名札マーク |
| [docs/bingo-chat.md](docs/bingo-chat.md) | ビンゴとイベントチャットの併設 |
| [docs/bingo-entry.md](docs/bingo-entry.md) | ビンゴ会場の入口 |
| [docs/participant-encrypted-chat.md](docs/participant-encrypted-chat.md) | 参加者チャットを参加者だけに限定する（暗号化） |
| [docs/slide-editor.md](docs/slide-editor.md) | 編集画面（スライド / 配信セット）の責務分割 |
| [docs/agent-deck-token.md](docs/agent-deck-token.md) | AI エージェントにスライドを書いてもらう・直してもらう一時トークン |
| [docs/lab-llm-slides-import.md](docs/lab-llm-slides-import.md) | LLM 生成スライドの JSON 取り込み |
| [docs/live-set-visual-design.md](docs/live-set-visual-design.md) | 配信セットのビジュアル設計 |
| [docs/browser-live-stream.md](docs/browser-live-stream.md) | 配信画面から手元の中継アプリ経由で YouTube に配信する（運営の手順と決まりごと） |
| [docs/event-card-editor.md](docs/event-card-editor.md) | イベント用カードエディター |
| [docs/card-brand-alignment.md](docs/card-brand-alignment.md) | プロフィールカードのブランド表示位置 |
| [docs/profile-social-links.md](docs/profile-social-links.md) | 公開プロフィールの連携アカウントリンク |
| [docs/avatar-upload.md](docs/avatar-upload.md) | 本人アイコンのアップロード |
| [docs/event-gallery-pagination.md](docs/event-gallery-pagination.md) | イベントギャラリーのページ送り |
