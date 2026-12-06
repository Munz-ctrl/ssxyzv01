-- Brief 03f: objects. Extends the ssx_v0_core tables (both are empty as of Dec 5).
-- Munzir applies this. Before it is applied the room shows no objects and the object calls refuse.

-- 1. The library. One row per thing that can stand in a room; a new request whose name matches a
--    shared one closely reuses it, so the same suitcase is never made twice.
alter table public.ssx_objects
  add column real_size_m numeric[] check (real_size_m is null or array_length(real_size_m, 1) = 3), -- [w, d, h] meters
  add column ref_image_path text,          -- the iso cutout (transparent png) in the ssx bucket
  add column ref_aspect numeric,           -- cutout width / height, for the card
  add column glb_path text,                -- optional 3d preview, later
  add column source text not null default 'preset' check (source in ('preset', 'generated', 'upload')),
  add column created_by uuid references auth.users (id) on delete set null,
  add column prompt text,
  add column name_key text,                -- normalized name, for reuse
  add column shared boolean not null default true; -- false: made from a player's own photo, never reused by others

create index ssx_objects_name_key on public.ssx_objects (name_key) where shared;

-- private (photo) objects are visible only to the player who made them
drop policy if exists "library read" on public.ssx_objects;
create policy "library read" on public.ssx_objects for select
  using (is_active and (shared or created_by = (select auth.uid())));

-- 2. Placements and ownership.
alter table public.ssx_room_objects
  add column space text not null default 'home',
  add column scale numeric not null default 1 check (scale > 0 and scale <= 4),
  add column verified boolean not null default false,   -- live photo proof
  add column mission_id uuid references public.ssx_missions (id) on delete set null,
  add column memory_id uuid references public.ssx_memory (id) on delete set null,
  add column clickable boolean not null default true;

-- states: boxed (a reward box, unopened), placed (on the floor), stored (in my stuff, off the floor)
alter table public.ssx_room_objects drop constraint ssx_room_objects_state_check;
alter table public.ssx_room_objects alter column state set default 'placed';
alter table public.ssx_room_objects add constraint ssx_room_objects_state_check check (state in ('boxed', 'placed', 'stored'));
alter table public.ssx_room_objects add constraint ssx_room_objects_rotation_check check (rotation in (0, 90, 180, 270));

-- one reward box per finished main quest
create unique index ssx_room_objects_one_box on public.ssx_room_objects (user_id, mission_id) where mission_id is not null;

-- clients may only move and turn their own objects (CLAUDE.md); everything else goes through /api
revoke update on public.ssx_room_objects from authenticated, anon;
grant update (tile_x, tile_y, rotation) on public.ssx_room_objects to authenticated;
