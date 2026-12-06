-- Brief 03d: walking and animations.
-- Munzir applies this. The app loads without it (no sheets = the still avatar and the glitch move);
-- the walk request and the admin page need it.

-- Sprite sheets for an avatar (docs/ANIMATION.md). A row is either a player's paid request
-- (status requested -> ready, or refunded after 72 h without an upload, still open for an upload)
-- or a sheet Munzir uploaded straight from the admin page (created as ready).
-- Players read their own rows. Every write goes through /api with the service role.
create table public.ssx_animations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  avatar_id uuid references public.ssx_avatars (id) on delete set null,
  kind text not null check (kind in ('idle', 'walk', 'custom')),
  name text,
  sheet_path text, -- {user_id}/animations/{id}.png in the ssx bucket, null until uploaded
  cols integer check (cols between 1 and 16),
  rows integer check (rows between 1 and 8),
  fps numeric check (fps > 0 and fps <= 60),
  fit jsonb, -- { scale, dx, dy, frame: [w, h] } from the importer: source frame px -> 800 x 1000 avatar canvas
  status text not null default 'requested' check (status in ('requested', 'ready', 'refunded')),
  price integer not null default 0 check (price >= 0),
  due_at timestamptz,
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  refunded_at timestamptz,
  announced_at timestamptz -- when the player saw `your walk is ready` (or the refund line)
);

create index ssx_animations_user on public.ssx_animations (user_id, created_at desc);
create index ssx_animations_open on public.ssx_animations (status, due_at) where status <> 'ready';

alter table public.ssx_animations enable row level security;
create policy "own animations read" on public.ssx_animations
  for select using (user_id = (select auth.uid()));
