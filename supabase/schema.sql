-- LaukSiapa schema — run in the Supabase SQL editor.
-- Idempotent: safe to re-run anytime.
-- Zero-login app: the anon key drives reads AND writes, so policies are
-- permissive on purpose. shortcut: no auth model, fine while bills are
-- unguessable random ids; revisit if bills ever become sensitive.

create table if not exists bills (
  id text primary key,
  restaurant_name text not null,
  host_name text not null,
  duitnow_qr_data_url text not null default '',
  bank_name text not null default '',
  bank_account_no text not null default '',
  service_charge_bps integer not null default 0,
  sst_bps integer not null default 0,
  rounding_sen integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists bill_items (
  id text primary key,
  bill_id text not null references bills(id) on delete cascade,
  name text not null,
  qty integer not null default 1,
  total_price_sen integer not null default 0,
  is_shared boolean not null default false,
  sort_order integer not null default 0
);

create table if not exists bill_participants (
  id text primary key,
  bill_id text not null references bills(id) on delete cascade,
  name text not null,
  is_paid boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists bill_claims (
  id text primary key,
  bill_id text not null references bills(id) on delete cascade,
  item_id text not null references bill_items(id) on delete cascade,
  participant_id text not null references bill_participants(id) on delete cascade,
  qty_claimed integer not null default 1,
  unique (item_id, participant_id)
);

create index if not exists bill_items_bill_id_idx on bill_items (bill_id);
create index if not exists bill_participants_bill_id_idx on bill_participants (bill_id);
create index if not exists bill_claims_bill_id_idx on bill_claims (bill_id);

alter table bills enable row level security;
alter table bill_items enable row level security;
alter table bill_participants enable row level security;
alter table bill_claims enable row level security;

drop policy if exists "anon full access bills" on bills;
create policy "anon full access bills" on bills
  for all to anon using (true) with check (true);

drop policy if exists "anon full access bill_items" on bill_items;
create policy "anon full access bill_items" on bill_items
  for all to anon using (true) with check (true);

drop policy if exists "anon full access bill_participants" on bill_participants;
create policy "anon full access bill_participants" on bill_participants
  for all to anon using (true) with check (true);

drop policy if exists "anon full access bill_claims" on bill_claims;
create policy "anon full access bill_claims" on bill_claims
  for all to anon using (true) with check (true);

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.bills, public.bill_items, public.bill_participants, public.bill_claims to anon, authenticated;

-- Idempotent migration for databases created before rounding existed.
alter table public.bills add column if not exists rounding_sen integer not null default 0;
