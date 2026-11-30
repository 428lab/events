-- 参加者が各自出す発表資料（docs/talk-materials.md）。飛び込みLTなど、タイムテーブルの
-- コマに紐付いていない人も出せる（参加確定なら誰でも。期限なし・運営へのお知らせなし。オーナー 2026-11-29）。
--
-- user_id: 出した人。退会の完全削除で行ごと消える（Q&A の質問と同じ扱い）。統合では勝ち側へ付け替える。
-- url: 資料の https URL。自分の events lab のスライドを選んだときは /d/<slug> の URL と deck_id を持つ。
-- og_image: 一覧のサムネ（https のみ。取れなければ空）。og_url はどの url から取ったか（url が変われば取り直す）。
-- schedule_item_id: 運営がタイムテーブルのコマに付けたとき。コマが消えたら外れるだけ（資料は残る）。
CREATE TABLE event_talk_material (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES event(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  deck_id TEXT,
  og_image TEXT NOT NULL DEFAULT '',
  og_url TEXT NOT NULL DEFAULT '',
  schedule_item_id TEXT REFERENCES event_schedule_item(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_event_talk_material_event ON event_talk_material(event_id, created_at);
