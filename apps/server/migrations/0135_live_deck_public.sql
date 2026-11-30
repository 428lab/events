-- 配信スライド（コマに紐付けた登壇者のスライド #571）を参加者に公開するか（docs/talk-materials.md）。
-- オーナー 2026-11-30「公開するかはスタッフが選べるようにして欲しい」。スタッフがコマごとに選ぶ。
-- 既定は非公開（#571 の「担当者本人と staff にだけ見せる」のまま）。
ALTER TABLE event_schedule_item ADD COLUMN live_deck_public INTEGER NOT NULL DEFAULT 0;
