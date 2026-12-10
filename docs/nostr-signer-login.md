# Nostr の署名アプリでログイン・連携する（NIP-46 / NIP-55）

Nostr のログイン（kind 22242 のお題に署名する）は、NIP-07 のブラウザ拡張のほか、秘密鍵をブラウザに置かない署名アプリでもできる。
画面は `apps/web/src/components/NostrConnectSheet.tsx`（ログインと、アカウント設定の連携で共通）、
やりとりは `apps/web/src/lib/nostrConnect.ts`。

## 入り方

| 入り方 | 向き | 使う場面 |
| --- | --- | --- |
| `nostrconnect://`（ボタンと QR） | 署名アプリがこちらにつなぐ | Amber などのスマホの署名アプリ |
| Amber を直接呼ぶ（NIP-55） | Android だけ。リレーを使わない | Android の Amber |
| **`bunker://` の URI を貼る**（2026-12） | こちらから署名サーバーにつなぐ | nsecBunker などの署名サーバー |
| 前回つないだ署名アプリ | 覚えた接続（localStorage） | 2回目以降 |

## bunker:// の URI（オーナー要望 2026-12-03）

- 形: `bunker://<署名サーバーの公開鍵 hex>?relay=wss://…&secret=…`。`parseBunkerUri` が読む。
  - 公開鍵は64桁の hex。
  - リレーは `wss://` だけで、1〜5個（多すぎる URI で大量につながない）。
  - `secret` は省略できる。
  - 形が違えば、つながずに「読めませんでした」と出す。
- NIP-05（`name@domain`）からの解決はしない。ブラウザから知らないドメインに問い合わせることになるため。
- `connectBunker` が、使い捨てのクライアント鍵で `connect [署名サーバーの公開鍵, secret, "sign_event:22242"]` を送る。
  - 応答が `ack`（または secret をそのまま返したもの）ならつながる。
  - 断られたら「断られました」、応答がなければ時間切れになる。
  - 購読は `since` 付きで、画面に戻ったときに1回だけ購読し直す（`nostrconnect://` と同じ）。
- つないだあとは、`nostrconnect://` と同じ接続（`NostrConnectSession`）として `requestSignEvent` で署名してもらい、次のログインのために覚える。
- 署名サーバーの公開鍵と本人の公開鍵は違うことがある（NIP-46）。ログインで使うのは署名済みイベントの `pubkey` で、サーバーはそれを検証する。そのため `get_public_key` は呼ばない。
- `secret` は connect を送るときに使うだけで、保存も表示もしない。
