-- お部屋の鍵: 「このスマホを鍵として登録」 (NFC シールのタッチで開く)
--  1 予約 (1 部屋) に 5 台まで。チェックアウトで使えなくなる (予約 ID で照合)。
--  method: 'tap' = タッチだけ / 'faceid' = Face ID・指紋 (パスキー) で確認してから
create table if not exists public.room_device_keys (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null,
  room_id uuid not null,
  label text not null default '',
  method text not null default 'tap',
  credential_id text,
  public_key text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists room_device_keys_res_idx on public.room_device_keys (reservation_id) where revoked_at is null;
create index if not exists room_device_keys_room_idx on public.room_device_keys (room_id) where revoked_at is null;
alter table public.room_device_keys enable row level security;
