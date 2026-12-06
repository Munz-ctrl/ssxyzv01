-- Brief 03d2: My Avatar.
-- Munzir applies this. The app still loads without it: the belt shows only your own avatars,
-- presets and the verified check wait for it, and profile answers pay once by checking the ledger.

-- 1. Avatars: live photo proof, and where an outfit change came from.
alter table public.ssx_avatars
  add column verified boolean not null default false,
  add column parent_id uuid references public.ssx_avatars (id) on delete set null;

-- 2. A preset standing in the room (a file in public/avatars, listed in config/avatar.json).
--    Null = your own active_avatar_id, or the placeholder when that is null too.
alter table public.ssx_profiles
  add column active_preset text;

-- 3. Each profile question pays once, ever: one ledger row per player and question.
create unique index ssx_ledger_profile_once on public.ssx_ledger (user_id, reason)
  where reason like 'profile_q:%';
