-- Brief 03y3: one object system. Munzir applies this.
-- Before it is applied, /api/objects answers "objects are not switched on yet" (as before 03f) and
-- the room shows no objects; everything else works.

-- 1. Objects can do something when tapped. open:missions now; open:memory, open:history and
--    responder later.
alter table public.ssx_objects
  add column "function" text check ("function" is null or "function" in ('open:missions', 'open:memory', 'open:history', 'responder'));

-- 2. The stack label, never shown to the player (03y3 3c). stable: a big object with a clear,
--    flat, steady top other things can sit on, at top_m meters. top: small or unsteady, the highest
--    point of a stack. Placing on top of a stable object comes in 03e.
alter table public.ssx_objects
  add column surface text not null default 'top' check (surface in ('stable', 'top')),
  add column top_m numeric check (top_m is null or top_m > 0);

-- the 3 objects made so far (a laptop, a plate of salmon, a framed portrait) are all `top`
update public.ssx_objects set surface = 'top', top_m = null where source <> 'starter';

-- 3. Starter objects: free shared rows listed in config/objects.json. The server writes them from
--    config (so more can be added without code); this only allows the source.
alter table public.ssx_objects drop constraint ssx_objects_source_check;
alter table public.ssx_objects add constraint ssx_objects_source_check check (source in ('preset', 'generated', 'upload', 'starter'));

-- 4. Real means a live photo (03y3 2): a placement that says real but was never verified was made
--    from a library photo or a memory entry. It becomes imagined (the ghosted look).
update public.ssx_room_objects set reality = 'imagined' where reality = 'real' and not verified;
