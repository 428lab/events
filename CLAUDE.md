# events lab — 開発メモ（エージェント向け）

製品の説明・デプロイ・環境変数は `README.md`、見た目の規則は `DESIGN.md`、機能ごとの設計は `docs/*.md` を読む。
ここには、毎回調べ直さずに済むように、構成・コマンド・既知の罠だけを書く。

## 構成
- `apps/web`: React + Vite + MUI。画面は `src/pages`、部品は `src/components`、API の hook は `src/api`
- `apps/server`: Hono on Cloudflare Workers + D1。ルートは `src/routes`、SQL は `src/db/repositories`、migration は `migrations/NNNN_*.sql`（連番。追加の前に main の最新番号を確認する）
- `packages/shared`: web と server で共有する型・定数・i18n
  - 文言は `src/i18n/messages/*.ts` に置き、**ja と en を両方**書く
  - UI に絵文字は使わない

## コマンド（リポジトリ直下で実行）
- Node は PATH に無い。`export PATH="$HOME/.nvm/versions/node/v24.20.0/bin:$PATH"` を通し、pnpm は `corepack pnpm` で呼ぶ
- 依存のインストール: `corepack pnpm install --frozen-lockfile`
- 型検査: `corepack pnpm -r typecheck`
- web のテスト: `cd apps/web && corepack pnpm vitest run <パス>`（全件は約 4.5 分）
- server のテスト: `cd apps/server && node scripts/run-tests.mjs <test/xxx.test.ts>`
  - 1 ファイルなら約 10 秒。全件は引数なしで、20 シャードに分けて走る
- DB の migration: `corepack pnpm migrate:local`
- テストデータ: `node apps/server/scripts/seed-local.mjs [--phase live|before|ended]`（ローカル専用。dev を止めてから実行する）
  - 開催中のイベント `/events/seed-meet-event` を作る。確定 11 人で、うち 5 人と出会い済み、出席チェック ON、順番待ちとキャンセルが 1 人ずつ

## 最小テストの決め方
実装中は、触った範囲のテストだけを回す。**全件は PR を出す前に 1 回だけ**流す。
- web の部品・画面: 同じ名前の `*.test.tsx`（例 `EventDetailPage.*.test.tsx`）
- server のルート・repository: `apps/server/test/` の該当ファイル（`grep -l <ルート名> apps/server/test`）
- shared の型・文言: `corepack pnpm -r typecheck`
  - i18n のキーを足したときは `apps/web/src/i18n/` のテスト（`keys.test.ts`・`dictionary.test.ts`）も回す
- `apps/web/src/noPolling.test.ts` のような静的な検査に引っかかったら、allowlist の扱いを既存に合わせる

## dev サーバ（127.0.0.1 だけにバインドし、確認が終わったら必ず止める）
- 起動前に `ss -ltnp | grep -E ':(8787|4280|4281)'` で、ポートが空いているか確認する
- API: `cd apps/server && npx wrangler dev --ip 127.0.0.1 --port 8787`
  - wrangler は `apps/web/dist` が無いと起動しない。初回は先に web を build する
- web（dev）: `cd apps/web && npx vite --host 127.0.0.1 --port 4280 --strictPort`。`/api` は 8787 へ proxy される
- web（本番ビルド）: `npx vite build --outDir <scratch>/web-dist` のあと、`npx vite preview --outDir <scratch>/web-dist --host 127.0.0.1 --port 4281 --strictPort`
- 止めるときは `ss -ltnp` に出る PID を kill する
- ログイン: `POST /api/auth/dev-login`（本文は空でよい）。`開発ユーザー`（@DevUser）として Cookie が発行される
  - `.dev.vars` で `ENVIRONMENT=development` のときだけ使える

## 既知の罠
- `wrangler d1 execute --local` や `migrate:local` を実行したあとは、次の dev 起動が `table _cf_ALARM has 3 columns` で落ちる
  - dev の起動前に `rm -f .wrangler/state/v3/*/*/metadata.sqlite*` を実行する（D1 の実データは消えない）
  - dev の実行中に `d1 execute` しない
- `pkill -f "wrangler dev ..."` や `ps | grep` → kill は、そのコマンドを含む**自分のシェルにも一致して**、自分を止めてしまう。PID で止める
- dev（React StrictMode）では、`/m/:token`（出会いの読み取り結果）が「記録しています…」のまま止まる（既存の不具合）。この画面は本番ビルド（4281）で確認する
- `setsid nohup ... &` の `$!` はラッパーの PID になる。古い vite が残っていると 4281, 4282… とずれて白画面になるので、`--strictPort` を必ず付ける
- branch を切り替えたら、vite を起動し直す

## UI の確認（手順の共通部分は `ui-check` スキル）
- 対象: 本番ビルド `http://127.0.0.1:4281`。スマホ幅 390px で撮る。必要なら en（`locale: "en-US"`）も撮る
- ログイン: ページを開く前に、`page.request.post("/api/auth/dev-login")` を実行する
- よく確認する画面
  - イベント詳細 `/events/:id`
  - 出会いの読み取り結果 `/m/:token`（`/api/meet/scan` を route で差し替えると撮りやすい）
  - プロフィール `/users/:id`
- スクリーンショットは orphan ブランチ `pr-screenshots` の `<issue番号>/` に commit する（scratchpad に一時 worktree を作って作業する）
  - PR には SHA で固定した `raw.githubusercontent.com` の URL で貼る
- 実機でしか確かめられないこと（カメラ、PWA、通知）は、PR に「未確認」と書く

## 進め方
- issue → `feature/*`・`fix/*` ブランチ → PR（本文に `Closes #N`）。main へ直接 commit しない
- commit・push・merge はユーザーの指示があったときだけ
- 既定の表示（従来の見た目）は変えない。新しい表示は条件付きで足す
