-- タッチで開く (NFC シール): 自動で開くまでの秒数 (0 = すぐ開く)
alter table public.smartkey_settings add column if not exists tap_ent_sec integer not null default 3;
alter table public.smartkey_settings add column if not exists tap_room_sec integer not null default 0;
