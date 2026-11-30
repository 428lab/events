-- スライドの OG 画像（/d/:slug を貼ったときの大きな画像。docs/slide-editor.md「共有リンクと OG 画像」）。
--
-- og_image_version: いま R2 にある OG 画像の版（アップロードした時刻）。NULL は「無い、または古い」。
--   画像はブラウザが1枚目のスライドから作って上げる（サーバーでは描けない）。
-- og_image_slide: その画像を作ったときの1枚目の中身（JSON）。編集画面は今の1枚目と比べて、
--   違えば作り直す。AI・取り込みが中身を書き換えたときは og_image_version を NULL にする
--   （次に編集画面を開いた人が作り直す）。
ALTER TABLE deck ADD COLUMN og_image_version INTEGER;
ALTER TABLE deck ADD COLUMN og_image_slide TEXT;
