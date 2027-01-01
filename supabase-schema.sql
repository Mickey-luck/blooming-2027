-- Blooming 2027 Time Capsule: Supabase SQL
-- Run this in Supabase Dashboard > SQL Editor.
-- RLS makes capsule entries insert-only before the unlock date and readable only after it.
-- This uses South Africa's UTC+02:00 time zone for the unlock instant.

create extension if not exists pgcrypto;

create table if not exists public.capsule_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_type text not null check (entry_type in ('prayers','wishes','goals','future')),
  content text not null,
  unlock_at timestamptz not null,
  sealed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint one_sealed_entry_per_type unique (user_id, entry_type),
  constraint capsule_unlock_date_check check (unlock_at = '2027-12-31 23:59:59+02'::timestamptz)
);

alter table public.capsule_entries enable row level security;

drop policy if exists "Insert own capsule entries" on public.capsule_entries;
create policy "Insert own capsule entries"
on public.capsule_entries for insert to authenticated
with check (
  auth.uid() = user_id
  and sealed_at is not null
  and unlock_at = '2027-12-31 23:59:59+02'::timestamptz
);

drop policy if exists "Read own capsule entries after unlock" on public.capsule_entries;
create policy "Read own capsule entries after unlock"
on public.capsule_entries for select to authenticated
using (
  auth.uid() = user_id
  and now() >= unlock_at
);

-- Deliberately no UPDATE or DELETE policies for capsule_entries:
-- once sealed, the entry cannot be changed or removed via the client API.

create table if not exists public.growth_journal (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_date date not null,
  entry_type text not null check (entry_type in ('Accomplishment','Gratitude','Answered prayer','Lesson learned','Monthly reflection')),
  content text not null,
  created_at timestamptz not null default now()
);

alter table public.growth_journal enable row level security;

drop policy if exists "Read own growth journal" on public.growth_journal;
create policy "Read own growth journal"
on public.growth_journal for select to authenticated
using (auth.uid() = user_id);

drop policy if exists "Insert own growth journal" on public.growth_journal;
create policy "Insert own growth journal"
on public.growth_journal for insert to authenticated
with check (auth.uid() = user_id);

drop policy if exists "Update own growth journal" on public.growth_journal;
create policy "Update own growth journal"
on public.growth_journal for update to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "Delete own growth journal" on public.growth_journal;
create policy "Delete own growth journal"
on public.growth_journal for delete to authenticated
using (auth.uid() = user_id);

-- Note: For stronger "cannot read even outside the website" secrecy, combine this
-- server-enforced RLS date gate with client-side encryption and a delayed key release.
