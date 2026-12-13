-- ゲストが言語を選んだ時刻 (部屋の画面・旅立ちモード・車内 iPad でそろえるため)。実行しなくても動きます (時刻が残らないだけ)
alter table reservations add column if not exists lang_set_at timestamptz;
