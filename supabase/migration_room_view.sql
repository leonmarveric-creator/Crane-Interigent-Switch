-- =============================================================================
--  お部屋の振替の「見せ方」 (管理画面の「部屋を変える」)
--    assigned_view = NULL            … 実際の部屋 (assigned_room_id) のまま見せる (今までどおり)
--    assigned_view = 'booked'        … お客さんには予約の部屋 (room_id) の名前・デザインで見せる (看板を付け替える)
--    assigned_view = 'booked-quiet'  … 同上。お客さんへのお知らせカードは出さない
--    assigned_view = 'quiet'         … 実際の部屋のまま。お知らせカードは出さない
--  鍵・機器・建物・道順は、どの場合も実際の部屋 (assigned_room_id)。
-- =============================================================================
alter table public.reservations add column if not exists assigned_view text;
