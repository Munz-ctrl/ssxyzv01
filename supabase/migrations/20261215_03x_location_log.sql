-- Brief 03x: a quiet location log (the map backend, no map yet).
-- Munzir applies this. Until then the locator still sets ssx_profiles.location and skips the log.
-- One row each time the locator resolves a place for an input: from the words (text) or the
-- phone's GPS. Memory entries and objects can point at a row later, so memories tie to places
-- and dates. Players read their own rows; every write goes through /api with the service role.
create table public.ssx_location_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  dump_id uuid references public.ssx_dumps (id) on delete set null,
  lat double precision,
  lng double precision,
  city text,
  source text not null check (source in ('text', 'gps')),
  at timestamptz not null default now()
);

create index ssx_location_log_user on public.ssx_location_log (user_id, at desc);

alter table public.ssx_location_log enable row level security;
create policy "own location log read" on public.ssx_location_log
  for select using (user_id = (select auth.uid()));
