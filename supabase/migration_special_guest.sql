-- ✿ スペシャルゲスト (予約ごとに管理画面で ON にする)。null = ふつうのゲスト / 'bloom' = ブルーム (今後 'mission' も)
-- スペシャルゲストだけ「🌸 花あかり」を選べて、選ばなかったときも花あかりでお出迎えする
alter table public.reservations add column if not exists special_theme text;
