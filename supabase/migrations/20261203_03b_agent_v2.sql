-- Brief 03b: agent v2 (the inner layer).
-- Munzir applies this before 03b is deployed: /api/dump writes the new columns.

-- 1. Memory: what the app knows about the player, in blocks. Written by the memory agent
--    (service role). The player reads and edits their own rows (03c); an edit from the client
--    marks the row as edited_by_player so the agent leaves it alone.
create table public.ssx_memory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  block text not null check (block in ('about', 'current_situation', 'places', 'people', 'work', 'habits', 'possessions', 'other')),
  title text not null,
  body text not null default '',
  source_dump_ids uuid[] not null default '{}',
  edited_by_player boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index ssx_memory_user_block on public.ssx_memory (user_id, block);

alter table public.ssx_memory enable row level security;
create policy "own memory read" on public.ssx_memory
  for select using (user_id = (select auth.uid()));
create policy "own memory update" on public.ssx_memory
  for update using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- A player's edit can change block, title and body only, and always marks the row as theirs.
create function public.ssx_memory_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') = 'authenticated' then
    new.id := old.id;
    new.user_id := old.user_id;
    new.source_dump_ids := old.source_dump_ids;
    new.created_at := old.created_at;
    new.edited_by_player := true;
  end if;
  return new;
end;
$$;

create trigger ssx_memory_touch before update on public.ssx_memory
  for each row execute function public.ssx_memory_touch();

-- 2. Missions: kinds, sub-missions, tiers, warm-ups, notes. Existing rows become mains.
--    notes = [{ text, at, dump_id }]: facts the agent attached ("bushwick: liked it, far from the L").
alter table public.ssx_missions
  add column kind text not null default 'main' check (kind in ('main', 'sub', 'today', 'daily')),
  add column parent_id uuid references public.ssx_missions (id) on delete cascade,
  add column tier text check (tier in ('tiny', 'small', 'medium', 'large', 'epic')),
  add column universal boolean not null default false,
  add column due_date date,
  add column sort integer not null default 0,
  add column notes jsonb not null default '[]'::jsonb;

create index ssx_missions_user_open on public.ssx_missions (user_id, status, kind);
create index ssx_missions_parent on public.ssx_missions (parent_id);
-- each universal warm-up exists once per player, even after the player removes it
create unique index ssx_missions_one_universal on public.ssx_missions (user_id, title) where universal;

-- 3. Daily checks: a daily can be checked once per local day. The unique key is the guard.
create table public.ssx_mission_checks (
  id bigint generated always as identity primary key,
  mission_id uuid not null references public.ssx_missions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  created_at timestamptz not null default now(),
  unique (mission_id, day)
);

create index ssx_mission_checks_user_day on public.ssx_mission_checks (user_id, day);

alter table public.ssx_mission_checks enable row level security;
create policy "own checks read" on public.ssx_mission_checks
  for select using (user_id = (select auth.uid()));

-- 4. Dumps: the hidden AI response and what the sorter decided (agents, reasons, place, dated event).
alter table public.ssx_dumps
  add column response text,
  add column route jsonb;

-- 5. Profiles: where the player is. { lat, lng, city, source: 'text' | 'gps', at }
alter table public.ssx_profiles
  add column location jsonb;
