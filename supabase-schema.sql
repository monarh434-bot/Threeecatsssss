-- Cat Hockey ELO demo schema for Supabase
-- Run this in Supabase SQL editor.

create extension if not exists pgcrypto;

create table if not exists public.player_profiles (
  id uuid primary key,
  name text not null,
  elo integer not null default 1000,
  wins integer not null default 0,
  losses integer not null default 0,
  draws integer not null default 0,
  coins integer not null default 0,
  skin_id text not null default 'blaze',
  skin_emoji text not null default '😺',
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.matchmaking_queue (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null unique,
  player_name text not null,
  elo integer not null,
  skin_id text not null default 'blaze',
  created_at timestamptz not null default now()
);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'live',
  host_player_id uuid,
  player_one_id uuid not null,
  player_two_id uuid not null,
  player_one_name text not null,
  player_two_name text not null,
  player_one_elo integer not null,
  player_two_elo integer not null,
  player_one_skin text not null,
  player_two_skin text not null,
  winner_id uuid,
  state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_touch on public.player_profiles;
create trigger trg_profiles_touch
before update on public.player_profiles
for each row execute function public.touch_updated_at();

drop trigger if exists trg_matches_touch on public.matches;
create trigger trg_matches_touch
before update on public.matches
for each row execute function public.touch_updated_at();

alter table public.player_profiles enable row level security;
alter table public.matchmaking_queue enable row level security;
alter table public.matches enable row level security;

-- Demo-friendly policies. For production, tighten these with auth.
drop policy if exists "profiles read" on public.player_profiles;
create policy "profiles read" on public.player_profiles for select using (true);

drop policy if exists "profiles write" on public.player_profiles;
create policy "profiles write" on public.player_profiles for insert with check (true);
create policy "profiles update" on public.player_profiles for update using (true);

drop policy if exists "queue read" on public.matchmaking_queue;
create policy "queue read" on public.matchmaking_queue for select using (true);

drop policy if exists "queue write" on public.matchmaking_queue;
create policy "queue write" on public.matchmaking_queue for insert with check (true);
create policy "queue delete" on public.matchmaking_queue for delete using (true);

create policy "matches read" on public.matches for select using (true);
create policy "matches insert" on public.matches for insert with check (true);
create policy "matches update" on public.matches for update using (true);

alter publication supabase_realtime add table public.matches;

create index if not exists idx_queue_elo on public.matchmaking_queue (elo, created_at);
create index if not exists idx_matches_status on public.matches (status, created_at desc);
create index if not exists idx_profiles_elo on public.player_profiles (elo desc);
