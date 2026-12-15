# Log

Newest first.

## 2026-12-15: brief 03x, housekeeping (built, migration applied)

`npm run typecheck` and `npm run build` pass, and 190 tests pass (3 new, in `api/_lib/account.test.ts`). I checked the Settings flow in a mocked session in headless Chrome (screens: `docs/screens/03x-*.png`).

**1. Old portfolio links.** `vercel.json` now permanently (308) redirects `/apps/portfolio` and `/apps/portfolio/*` to `/portfolio`. This is checked only by reading the config: the dev server does not run Vercel's redirects.

**2. Email sender check.** Nothing is configured yet: `RESEND_API_KEY` and `ADMIN_EMAIL` are not set in Vercel, so a walk request reaches Munzir through the admin page only.
- Every request logs which sender was used (`email sender: resend` or `email sender: admin page only`).
- The admin page says it under the title: "new requests reach you by: ...".
- To switch email on, set `RESEND_API_KEY` and `ADMIN_EMAIL` (optionally `RESEND_FROM`) in Vercel. This is the same Resend account as the Supabase sign-up email item on Munzir's checklist.

**3. Location log.** Migration `supabase/migrations/20261215_03x_location_log.sql` (applied Dec 15, checked: columns, row level security on, one read policy for the player's own rows) adds `ssx_location_log` (`user_id, dump_id, lat, lng, city, source text | gps, at`).
- Players can read their own rows; only `/api` writes.
- Each time the locator resolves a place for an input (from the words or the GPS), `/api/dump` writes a row beside the profile's location line.
- Until the migration is applied, the write is skipped quietly and nothing else changes.

**4. Factory reset and delete account.** These are two new rows at the bottom of Settings, in red. Each opens a short warning and a field that wants the word itself (`reset`, `delete`); the button stays off until the word is typed. The server checks the word again.
- **Factory reset** (`/api/account`):
  - Deletes every row with the player's `user_id` in every `ssx_` table, children first so no key between them blocks it: room objects, checks, ledger (the wallet is a view of it), dump parts, wishlist, vault, location log, memory, missions, animations, profile, avatars, jobs, dumps.
  - Also deletes the player's own photo objects (the shared library stays) and every file under their folder in storage.
  - The app then reloads and starts as a brand new player: the profile and starter objects come back on the first load, like a new sign-up.
- **Delete account:** the reset, then the sign-in through the Supabase admin API. It signs out here and the sign-in screen says "your account is deleted."

**Legacy foreign keys** (checked read-only in the database): `locations.created_by` points at the sign-in with no delete action, so a hard delete fails for anyone who made a location. `dressup_personal_credits.user_id` cascades, so a hard delete would remove legacy rows. Both conflict with "leave legacy rows alone", so the sign-in is **soft-deleted**: it can never sign in again and its email is freed, while the row stays and no legacy table is touched. `players.owner_id` has no foreign key to the sign-in.

**Not checked:** a real reset or delete against the database (only the in-memory test and the mocked UI), the redirect on Vercel, and a real location log row (the table is in, but no input has written to it yet).

**Munzir's checklist (not code, still open):** Resend as the Supabase email sender and higher auth rate limits; 3 to 5 testers; the one-week honest check.

## 2026-12-15: brief 03d3, My Avatar v2 (built, not deployed)

`npm run typecheck` and `npm run build` pass, and 187 tests pass. The new tests cover the 4 facings (`shared/walk.test.ts`) and the zoom curve (`src/scene/camera.test.ts`). I checked it in a mocked session in headless Chrome, portrait 390 x 844 and landscape 844 x 390 (screens: `docs/screens/03d3-*.png`). No migration.

**1. Profile questions in Memory.** They sit at the top of Memory with the progress bar, and still pay `profile_question` (50) once each. Only unanswered questions show; once all are answered, the bar and the block go away and the answers stay editable as memory entries (`src/components/ProfileQuestions.tsx`).

**2. Layout.**
- **Banner:** My Avatar has no top block now. The name and level (`munzir · lv 2`, the player's level from the HUD) sit on a pale plinth just under the avatar's feet, drawn by Scene and following zoom and pan, so the banner never covers the avatar.
- **Bottom block:** `[ x ]`, the skin belt, then `[ new avatar ]` (the outfit change, was "edit avatar") and `[ upgrade skin ]` (was "enhance"). Skills & stats is gone. A swipe down on the block, `[ x ]` or tapping the avatar again still close it.
- **Levels:** every belt preview shows its level in a strip along its bottom: `lv 0` to `lv 2`, or `lv max` for the default skin.

**3. Camera.**
- Portrait frames the avatar's middle at 42% of the screen height (`my_avatar_frame`). In the run the banner ends at 524 px and the bottom block starts at 631 px. Landscape keeps the avatar left of the panel.
- **Zoom curve:** in `config/camera.json` > `moves.my_avatar_zoom`, 90% of the move in 1 s with a fast ease out, then the last 10% over 8 s. Closing uses the same curve.
  - Measured on the banner: about 52% at 0.25 s, 79% at 0.5 s, 90% at 1 s, then 3 px more over the next 8 s.
  - If the avatar walks during the slow part, it ends and the follow camera takes over.

**4. Upgrade skin.**
- Levels come from `config/avatar.json` > `upgrade`: 1 back view (4 directions), 2 side views (locked), 3 walk (the 03d hand-made request, moved here unchanged).
- **Level 1** costs `costs.skin_level_1` (150, a placeholder). `/api/avatar` `{ action: 'upgrade', level: 1 }` runs the same steps as the avatar maker: template swap with the back-view template plus the skin's raw front, cutout, normalize. It is an avatar job, so the existing polling, the `...` bubble and "one at a time" all apply.
  - The result is saved as an `ssx_animations` row (`kind custom`, `name back`, one frame), so it counts toward the skin's level. The skin stays active, and the cubes are charged only when it is done.
- **4 facings:** with a back view, the still avatar picks the nearest of 4 diagonals: the front, the front mirrored, the back, the back mirrored. A walk or idle sheet, when there is one, still wins. Which way the front faces is `upgrade.back.front_faces` (set to `down-left`; please check against the template). `03d3-facings.png` shows all four, with a blue-tinted copy of the front standing in for a real back view.
- **Off for now:** `agent/refs/avatar-back-template.png` is not in the repo, so `upgrade.back.enabled` is false. The level shows "not open yet" and the server refuses (it also refuses while the file is missing). Nothing else changes. To turn it on: add the template, set `enabled: true`, and check the prompt in `upgrade.back.prompt`.

**5. Default skin.** `config/avatar.json` > `default_skin` lists the mannequin's sheets and back view as files under `public/avatars/`. They are empty until Munzir provides them. A skin now loads from repo files as well as storage: picking the mannequin (or having nothing picked) uses those files, and it shows `lv max`, with every level marked "included".

**Decisions to check:**
- **Banner level:** the level on the banner is the player's level, not the skin's (the skin's level is on its belt preview).
- **Two "new avatar" titles:** `[ new avatar ]` opens the outfit change (same you, new clothes), and the belt's `[ + ]` still opens the maker from photos. Both sheets say "new avatar". On a preset, `[ new avatar ]` offers `[ from photos ]`.
- **Where the back view lives:** it is an animation row and not a new column, so no migration was needed.

**Not checked:** a real back view (no template), a phone.

## 2026-12-15: brief 03y3, playtest fixes (built, not deployed)

`npm run typecheck` and `npm run build` pass. 184 tests pass; 7 of them are new: `shared/dates.test.ts`, plus new and longer cases in `api/_lib/dump-flow.test.ts`. I checked every item in a mocked session in headless Chrome at 390 x 844, with every Supabase and `/api` call stubbed (screens: `docs/screens/03y3-*.png`). Nothing ran against the real database, the real agents or Replicate.

**Migration `supabase/migrations/20261215_03y3_objects.sql`, applied Dec 15.** Checked after: the three columns exist, all 3 objects are `top`, the source check allows `starter`, and the 2 real but unverified placements are now imagined. It adds three columns to `ssx_objects`: `function` (what a tap opens), and the hidden `surface` and `top_m`. It also allows `source = 'starter'` and turns every placed object that is real but not verified into imagined (today that is the salmon plate and the pixel portrait). Until it runs, the room has no objects ("objects are not switched on yet"), the same as before 03f.

**1. Cube icon.** A small black square drawn by the client (`src/components/Cube.tsx`), used in the HUD, receipts, prices, history and admin. The server sends numbers only; its "not enough cubes" errors say `this costs N`. No 🧊 is left in `src`, `api`, `shared` or `config`.

**2. Real means a live camera photo.** `realityOf(photo, live)` in `makeObject.ts` decides it everywhere: a photo taken now with the camera is real (and verified), while a library photo or words make it imagined. The add-object note says so. Objects placed from memory are imagined.

**3. One object system.**
- The test box is gone from `config/animation.json` and from `Player.tsx`. Every object takes the same path: tap, walk over, then the panel, or the object's function.
- `function` on `ssx_objects`, with `open:missions` used now (`open:memory`, `open:history` and `responder` are allowed for later). A function object opens its window instead of the panel. The window gets `[ ... ]`, which opens the object's panel (move, rotate, store, remove).
- **Starters** (`config/objects.json` > `starters`, rows `starter_<key>` in `ssx_objects` with `source = 'starter'`, synced from config by the server):
  - test box: drawn as a box.
  - glowy hue: drawn as a glowing orb.
  - mission board: a card that opens Mission Center.
  - Every player gets the test box and the mission board once (`ssx_profiles.onboarding.starters_given`); the glowy hue waits in the belt.
  - The belt sits at the top of the add-object sheet. A starter is free and is placed at once on the tapped tile.
- **The mission board picture** is a placeholder in the repo (`public/objects/mission-board.png`, also the test box and hue). I have no Replicate token locally, so the admin page gets a **starters** section with `[ make picture ]`. It runs the object pipeline once into the shared library and the board switches to that picture; you can run it again or replace the file.
- **3c `surface` and `top_m`:** the object agent now fills them (prompt updated with examples). They are hidden and not used yet. The migration sets the existing three to `top`; the starters come from config (the box is `stable`, 0.5 m).

**4. Input box.**
- The questions now rotate whenever the field is empty, focused or not. Opening the panel focuses the field, which is why they never moved before. In the run, 3 different questions showed in 10 s while the field was focused.
- After a send the panel stays open, and the AI's short response sits where the questions were, in the same style, until the next input or until the panel closes. `/api/dump` now returns `response`.

**5. Show less.**
- Under a main mission, Mission Center shows one line: tier · progress (done subs / subs) · `next:` the first open sub or step. The agent's notes fold behind `notes (n)`.
- Receipt lines are one short line each, with titles cut at 40 characters. "+N next steps attached" is gone, and commands show only their detail.
- The receipt overlay now also shows `note` lines: a box dropped, or saved but not read.

**6. Dev trace, admins only** (`ADMIN_USER_IDS`; the client asks `/api/admin` `me`, and everyone else gets a 404 and sees nothing).
- Input History shows today's inputs and failures at the top, and a `[ trace ]` toggle inside each input.
- The trace shows:
  - the sorter's plan and reasons, and the agents that ran
  - each agent's edits and skips
  - the event (with its date) and the place
  - per call: model, seconds and tokens, a retry when there was one, and the error
- Every call is recorded through an `AsyncLocalStorage` in `llm.ts`, so no agent code changed, and saved in `ssx_dumps.route.trace`. Inputs from before 03y3 say "no timing".

**7. Agent bugs.**
- **Dates:**
  - Every agent's context now has `today_long` (for example "sunday 6 december 2026"), and the prompts say to work dates out from it.
  - Code then checks: `eventDate` works out the plain relative phrases itself ("in 6 weeks", "tomorrow", "next month", "3 days from now"), and moves a past date that came with a future phrase forward a year. `futureOnly` keeps mission deadlines from landing in the past.
  - The Dec 6 case ("in 6 weeks" stored as 2026-01-17) now gives 2027-01-17, as tested in `dates.test.ts` and end to end in `dump-flow.test.ts`.
- **The Dec 9 blank** was not a crash. "I want a big luxurious couch in my space" was sorted as a `space_edit` command, so no agent ran, and a response was only saved for real inputs. Every input that is not spam or risk now gets a response; a command the sorter gave no line for gets a fallback. For a space edit it says how to add it: hold the room, tap a floor tile, `[ + add object ]`.
- **No silent failures:**
  - Every agent call is tried twice.
  - If the sorter or an agent still fails, the input is saved and the dump gets `route.failed`. The receipt says "saved, but not read yet. try again from input history.", and Input History shows `[ try again ]` (`{ action: 'retry' }` on `/api/dump`).
  - A retry reruns only what failed, using the dates of the day it was said, and never pays the input or a mission twice (tested).
  - Once read, the input has nothing to try again.

**Decisions to check:**
- **Starters given:** only the test box and the mission board go in a new room. The glowy hue just waits in the belt.
- **Look:** the box and the hue are drawn by the scene, not pictures, so they light and glow like the room. The board is a card like every other object.
- **Questions on the receipt:** a command's line shows only its detail (`room edit: add a big luxurious couch`), without "saved for later". The response in the input box says what happens to it.

**Not checked:** the real agents writing `surface` and `top_m`, a real retry against Anthropic, `[ make picture ]` against Replicate, landscape, a phone.

## 2026-12-15: brief 03p, smoothness (built, not deployed)

`npm run typecheck` and `npm run build` pass. 177 tests pass; 13 of them are new, in `src/lib/game.test.ts`, `src/scene/activity.test.ts` and `api/_lib/sheets.test.ts`. No new features. No migration.

**How it was measured.** Add `?perf=1` to the URL: a line at the bottom shows frames per second, Scene renders per second (and the total), requests since the last second and the last load in ms. The numbers below come from a mocked session in headless Chrome, 390 x 844 at dpr 2. Every Supabase and `/api` call was answered by a stub after 90 ms. The GPU was software (swiftshader), so frame counts are comparable with each other, not with a phone. Frames and renders are counted over each step plus 3 s after it.

| step | before | after |
| --- | --- | --- |
| standing still, 3 s | 46 frames (about 15 fps) | **0 frames** |
| open mission center | 2 Scene renders, 31 frames | **0 renders, 0 frames** |
| check a daily | 38 Scene renders, 19 requests, tick after 435 ms | **0 renders, 1 request, tick after 25 to 66 ms** |
| edit a memory entry | 8 Scene renders, 19 requests, saved after 560 ms | **0 renders, 1 request, saved after 31 ms** |
| walk across the room | 10 Scene renders | **0 renders** (56 to 67 frames over 4 s, the same as before) |
| slow tap (700 ms press) | 6 renders, the avatar walked | 0 renders, the avatar walks |
| first load | loadGame 1271 ms, 21 requests | loadGame 773 to 1300 ms, 21 to 22 requests (the same work, the mock varies) |

The cube count-up after a check takes 1.7 s either way: it is the animation, not a wait.

**Part 1: no full reloads.**
- `loadGame` is now six small loaders (`loadParts`): wallet, missions, memory, history, room and avatar. The full load runs only on start, sign-in, and coming back to the tab after more than 30 s away.
- **Checking a mission** ticks at once and the reward starts counting from the mission's own price; when the server answers, the count runs on to the real total (the mock answers 15 for a +5 daily and the overlay ends at +15). Then the wallet comes from the answer, and only the missions reload (not for a daily). If the server refuses, the tick goes back and the reason shows (`03p-check-at-once.png`).
- **Mission edits** (add, rename, move, remove) and **memory edits** (add, update, remove) show at once, with the same title cleaning the server uses (moved to `shared/missions.ts`). A new entry has a temporary id until the server answers; it cannot be tapped until then. On an error the change is undone and the reason shows.
- **Polls:** an object job reloads objects and the wallet when it finishes. A surface job patches the room and reloads the wallet. An avatar job reloads the avatar and the wallet. Objects and surfaces are charged when the job finishes, which is why the wallet reloads then.
- **Stable pieces:** a reload keeps unchanged rows as the same objects and returns the same game when nothing changed (`mergeGame`), and Scene's callbacks never change, so a reload of missions does not touch the room.

**Part 2: walking.**
- Scene is wrapped in `memo`. The avatar's tile lives in the walker, and Scene sets state only when the set of walls that should be cut away changes (`cutKey`).
- The 2-tile auto-close for an open object runs in the frame loop (`Reach`), on frames the walk draws anyway.
- Walls memoise their runs, heights and cut state.

**Part 3: taps.**
- A tap is judged by distance only (8 px). A slow press is still a tap. What the tap will do is decided when the finger goes down, and that thing lights up at once: an object or the avatar glows brighter, and a floor tile gets a white mark that fades after release. The action still happens on release.
- A hold is only set up where a hold does something (entering edit mode). The ring and hold sound start after `edit_hold_shows_after_ms` (800 ms, in `config/camera.json`); from then on the press is a hold and is no longer a tap, and releasing early cancels both. Pointer capture is taken only for a drag, a pinch or a hold.
- The first tap after the app opens works (in the run it is the walk across the room).

**Part 4: frames.**
- Nothing invalidates forever now. The glows on objects, boxes, the test box and the avatar outline pulse for 6 s after anything happens (a tap, a walk, a new object), then ease to rest and stop asking for frames. Standing still draws 0 frames. The idle sheet draws only at its own fps, on a timer.
- In dev, or with `?perf=1`, a watchdog warns in the console if a walk, a glow or the camera says it is moving but no frame is drawn or waiting for 200 ms. No warnings in the final runs.

**Part 5: sheets.**
- When an admin publishes a sheet, `/api/admin` also stores `<name>.half.webp` beside it. Every frame is at half size with 4 px of clear space around it (`half_sheet` in `config/animation.json`). The original PNG is kept. The room signs the half path first and plays from the original if it is missing, so sheets published before 03p keep working. No live sheets exist yet (`ssx_animations` is empty), so nothing needs to be backfilled.
- **The legacy walk** (`assets-src/animations/munz-legacy/walk.png`, 5080 x 6354, 8 x 8): the PNG is 7.6 MB; the half WebP is 2608 x 3240 and 0.58 MB. GPU memory goes from about 129 MB to about 45 MB with mipmaps. Making it takes about 2.2 s on the server. Strips of the avatar mid-walk: `03p-legacy-walk-half-webp.png` and `03p-legacy-walk-original-png.png`. They look the same at this size, and no frame shows any of its neighbour.
- **Mipmaps are kept.** The padding stops the next frame bleeding in, and alpha is premultiplied before the mips are made (and undone in the shader), so edges do not get dark halos. Zoomed out, the figure stays smooth instead of sparkling.
- No texture is larger than `gl.capabilities.maxTextureSize`: a bigger image is scaled down on a canvas first.
- The walk sheet loads after the room is up (when the browser is idle). Until it arrives a walk is a glitch move.

**Part 6: small checks.**
- **dpr:** phones (coarse pointer) draw at most 1.75 device px per css px; desktops keep 2. In the run, 1.75 drew about 20% more frames over the same walk (81 against 67). Side by side, upscaled to a 3x screen, the difference is a barely softer shirt print (`03p-dpr-2-vs-1.75.png`).
- **First sound:** the audio context is made on the first touch, and that touch also plays one silent sample and makes the noise buffers, so the sound on release does not wait. Noise buffers are made once and kept.
- **Fetches:** each image was fetched once and each path signed once (the sign cache also shares a request already in flight).

**Decisions to check:**
1. **Glows rest when nothing happens.** 03y said "never a static glow". The brief wins: standing still has to draw nothing but idle frames, so after 6 s quiet the glow holds steady at its middle brightness and pulses again on the next tap or walk.
2. **Hold threshold is 800 ms.** I tried 600 ms; a slow tap of 700 ms then became a hold. 800 ms keeps 700 ms presses as taps and the full hold is still 3 s.
3. **No migration for the half sheet.** Its path comes from the sheet's path by a fixed rule (`halfPath` in `shared/sheet.ts`).

**Not done or not checked:**
- Nothing ran on a real phone or a real GPU. The frame counts come from a software renderer.
- The half sheet has not been made by the real admin publish yet, only by the same function in a script and a unit test.
- Landscape was not measured.

## 2026-12-06: brief 03f, objects (built, migration applied, not deployed)

`npm run typecheck` and `npm run build` pass. 164 tests pass; 13 of them are new, in `shared/objects.test.ts`, `api/_lib/tools/makeObject.test.ts` and `src/scene/Objects.test.ts`. Checked in a mocked session in headless Chrome at 390 x 844. Every `/api/objects` and `/api/dump` call was answered by a stub, with drawn stand-in cutouts. Screens are in `docs/screens/03f-*.png`. **Nothing has run against the real database, the object agent or Replicate yet.**

**Waiting on Munzir for:**
1. ~~Apply `supabase/migrations/20261207_03f_objects.sql`.~~ **Applied** by Claude on 2026-12-06 at Munzir's request in chat. Both tables were empty beforehand. Checked afterwards: every new column exists with its default; the state check is `boxed | placed | stored`; the rotation check, both indexes and the new "library read" policy are in place. The `authenticated` role can update only `tile_x`, `tile_y` and `rotation`, and `anon` cannot update at all. Row level security is still on for both tables. Before it was applied the room has no objects: `/api/objects` answers 503 "objects are not switched on yet", the client shows an empty room, and inputs, missions and memory work as before. What the migration does:
   - New library columns: `real_size_m`, `ref_image_path`, `ref_aspect`, `glb_path`, `source`, `created_by`, `prompt`, `name_key`, `shared`.
   - New placement columns: `space`, `scale`, `verified`, `mission_id`, `memory_id`, `clickable`.
   - `state` becomes `boxed | placed | stored`.
   - One box per quest (a unique index).
   - Players may update only `tile_x`, `tile_y` and `rotation` on their own placements.
2. Deploy. `REPLICATE_API_TOKEN` is already used by the avatar; nothing new to set.

**What works (in the mock):**
1. **Reward box.** A finished main quest drops a box: from `/api/dump` after the missions check, or from `/api/mission/check`. The receipt adds "a box dropped in your room".
   - **Drop:** the box has no tile yet. The scene sets it on the nearest free tile next to the avatar and tells the server. It falls in and thuds.
   - **Open:** tap it, the avatar walks beside it, it opens with a new sound (`unbox`) and the object pops out (`03f-1-box-open-strip.png`). If the object is still being made, a note says so and the box stays shut.
   - **Link:** the object carries the quest's `mission_id`, and its panel says "from a quest · ship the portfolio site".
2. **Input photo.** `[ pic ]` in the input panel is live now: `[ take one now ]` or `[ from library ]`, plus a thumbnail you can tap to drop the photo. Text is still needed.
   - **Sending:** the photo goes up first, then comes with the text. The sorter sees it.
   - **The offer:** when the input routes `visual`, the receipt shows `[ add to my space · 20 🧊 ]`. Tapping it keeps the overlay open and starts the object (`03f-5-receipt-offer.png`).
   - **Real and verified:** a photo taken just now with the camera makes the air max real and verified. It has the white sticker edge (`03f-5-airmax-closeup.png`), and its panel says "real · verified" with the drawn check.
3. **Floor tile.** This lives in edit mode (hold 3 s), as in the 06 sketch. Tap a floor tile: the bar says `floor · tile 1, 2` and offers `[ + add object ]`. That opens a sheet with a few words or a photo (taken now or from the library), and the price is on the confirm button: `[ make it · 20 🧊 ]` (`03f-6-add-object-sheet.png`).
   - **Words** make an imagined object: ghosted, with lower opacity and saturation (`03f-6-lamp-ghosted.png`).
   - **A photo** makes a real one.
4. **Memory.** Every possessions entry gets `[ place · 20 🧊 ]`. Once its object exists it shows `[ place ]` (free, brings it back out) or "in your space". A `my stuff` list of stored objects, each with `[ place ]`, sits under the possessions block (`03f-4-memory-my-stuff.png`).
5. **Object panel.** Tap an object: the avatar walks beside it, the object floats, and the panel shows its name, origin, real or imagined, and verified (`03f-2-panel.png`). The panel sits under the HUD so the object stays in view.
   - **Move:** a hint says "tap a free tile for leather suitcase", and the next floor tap moves it there.
   - **Rotate:** a quarter turn. The footprint swaps and the card mirrors.
   - **Store:** puts it in my stuff.
   - **Remove:** asks "remove it for good?" first.
   - **Closing:** the panel closes when the avatar walks more than 2 tiles away, like the 03y box.
   - **Checked:** rotate, move, store and place from my stuff all ran.
6. **Rendering.** Each object is a camera-facing card of its cutout, sized from the real size: the real height plus the top as the camera sees it.
   - **Placement:** the card stands at the footprint centre, sunk so the picture's bottom edge lands on the front corner. It sits on the 03y soft round shadow.
   - **Glow:** a faint glow pulses around every object; it is a soft gradient, so it never reads as the sticker edge.
   - **Taps:** a tap on the clear corners of a card falls through to whatever is behind it.
   - **Walking:** footprints are blocked tiles, so the 03y2 smoothed path goes around them.
7. **Jobs.** Object jobs advance one step per poll, every 3 s, like the avatar. A finished job reloads the room and the wallet. A failed one says why. A job still working when the app was closed is picked up on load.

**Decisions and conflicts with the brief:**
- **Who names the reward.** The brief says the missions agent names the object. But checking a quest by hand never runs the missions agent, so the object agent names it from the quest title when the box drops. Same result, one path for both ways a quest can finish.
- **The floor tile add is in edit mode.** A plain floor tap walks, so "tap an empty tile" there would fight walking. The 06 sketch puts Add Asset in edit mode's floor selection.
- **Reuse.** Typed, reward and memory requests reuse a shared library object when the names match at 0.8 or better (token overlap; `config/objects.json` `reuse.similarity`). A player's own photos never match the library: their pictures are private (`shared = false`, in their own folder). A reused object costs the same as a new one. Reuse is covered by the unit tests in `makeObject.test.ts`, not in the browser.
- **Tiles.** The server checks every tile: inside the room, off other objects, no wall through the footprint. An object with no tile (a reward, something placed from memory or my stuff) is set down by the client next to the avatar, using the same rule (`fits` now lives in `shared/objects.ts`).
- **Rotation** is a quarter turn of the footprint plus a mirrored card for 90 and 270. There is one picture per object, so it is never a true back view.
- **Not wired:** `proof_bonus.live_photo_item` (an extra reward for a live object photo). `glb_path` stays empty.
- **Prices:** `costs.item` is 20, a placeholder until the economy session. Rewards are free.

**Not checked:**
- Real generation: the Nano Banana prompt, the cutout, or the sizes from the object agent.
- Picture urls signed by the real storage, and how the cards look with real cutouts.
- Landscape layout of the new panel and sheet.
- Anything on a real phone.

## 2026-12-05: brief 03y2, movement tweaks (built, not deployed)

`npm run typecheck` and `npm run build` pass. 151 tests pass, 5 of them new (straight lines in `shared/walk.test.ts`). Checked in a mocked session in headless Chrome at 390 x 844. Screens are in `docs/screens/03y2-*.png`; the trail pictures stack frames of one walk. **Not checked on a real phone**: speed, lag and touch feel need your hands after a deploy.

1. **Faster walk.** `speed_m_per_s` is now 2.2 (`config/animation.json`). The walk sheet plays at `speed / sheet_speed_m_per_s` (1.4, the speed the legacy sheet was drawn for), so its 12 fps becomes about 19 and the feet keep pace. Not watched with a real walk sheet; the mocked runs used the glitch move.
2. **Camera follows (portrait).** Zoomed in, the camera eases after the walking avatar with a slight lag (`follow.lag_s` 0.3). It only moves once the avatar leaves a small dead zone, and it keeps easing for a second after the avatar stops (`03y2-follow-strip.png`). While My Avatar is open it holds the avatar at its framing spot instead of the centre. Landscape keeps the 03d rule: it moves only when the avatar nears the edge. A drag, pinch or wheel pauses follow until the next walk. The avatar-tap focus and the 02d zoom and pan are unchanged.
3. **Straight lines.**
   - **Open floor:** the avatar walks straight from where it is to the tile centre at any angle (`03y2-straight-trail*.png`). The facing row is the nearest of the 8 screen directions to each leg, so it changes only when the leg does.
   - **Something in the way:** the A* path is smoothed. Every waypoint with a clear line to a later one is dropped, so corners take a few legs (`03y2-around-wall-trail.png`).
   - **Clear line:** a line counts as clear when it keeps `walk.clearance_m` (0.2 m) from every wall segment and every item tile. The functions are `clearLine` and `smoothPath` in `shared/walk.ts`.
   - **Glitch move:** it uses the same legs.
   - **Changing course mid-walk:** a new tap starts from wherever the avatar is on its leg.
4. **The avatar wins.** A tap inside the avatar's bounds on screen always picks it, before walls, objects or the floor behind it. The bounds run from feet to head, 0.28 m either side, plus a 0.08 m margin that is never less than 12 px (`avatar_tap` in `config/animation.json`). Taps on the head, chest, shin and just beside the feet all opened My Avatar.
5. **The interface wins.** The canvas already listened only to its own element. The leak was the HUD: its text lines let taps through to the room. It now takes its own taps. Checked by counting walk sounds: none from taps on the HUD, on the level bar, inside an open sheet, from a drag that starts on a sheet and drifts onto the room, or from wheel scrolling over a sheet.

**Decisions:**
- **No follow at 1x.** The camera never leaves the 1x frame (02d), and at 1x the whole room is in it, so portrait follow does nothing until you zoom in. If you want the default view zoomed so that follow is always on, that is a new number in `config/camera.json`; say so.
- My Avatar's middle band is clear on purpose, so a tap there still reaches the room.
- Tapping the floor right behind the avatar now picks the avatar. That is the point of the rule, but it means you can't walk to a tile hidden behind your own body.

## 2026-12-05: brief 03d2, My Avatar (built, migration applied, not deployed)

`npm run typecheck` and `npm run build` pass. 146 tests pass, 9 of them new (`api/_lib/profile.test.ts` plus 4 more in `createAvatar.test.ts`). Checked in a mocked session in headless Chrome at 390 x 844 and 844 x 390. Screens are in `docs/screens/03d2-*.png`. **Nothing has run against the real database or Replicate yet.**

**Waiting on Munzir for:**
1. ~~Apply `supabase/migrations/20261206_03d2_my_avatar.sql`.~~ **Applied** by Claude on 2026-12-05 at Munzir's request in chat. Checked: `ssx_avatars.verified` (boolean, not null, default false) and `parent_id` (foreign key to `ssx_avatars`, on delete set null), `ssx_profiles.active_preset`, and the unique partial index `ssx_ledger_profile_once` all exist; row level security is still on for all three tables. No duplicate `profile_q` rows existed before the index. It adds `ssx_avatars.verified` and `parent_id`, `ssx_profiles.active_preset`, and a unique index so each profile question pays once. The fallbacks for running without it stay in the code, harmless.
2. Still open from 03d: `ADMIN_USER_IDS` in Vercel, then deploy.

**What works (mocked):**
- **Opening it.** Tap the avatar: the 02d zoom plus the 03y outline, then My Avatar. While it is open, the camera puts the avatar's middle at a set spot on screen (`moves.my_avatar_frame` in `config/camera.json`). In portrait that is between the top and bottom blocks; in landscape, left of the right panel. `[ x ]`, a swipe down or tapping the avatar again closes it, and the camera eases back to 1x (`03d2-1-my-avatar.png`, `03d2-6-closed.png`, `03d2-7-landscape.png`).
- **Layout.** Portrait: title and `[ x ]`, the profile bar with a percent, and the belt on top; `[ edit avatar ] [ enhance ] [ skills & stats ]` at the bottom; the room clear between them. Landscape: one panel on the right. `[ + ]` hides while My Avatar is open, because in landscape it would sit on the avatar.
- **Profile completion** (`config/profile_questions.json`, `POST /api/memory {action: 'profile'}`):
  - Each answer becomes a player-written memory entry in its block.
  - It pays `profile_question` (50) once per question, ever, guarded by the unique index. Editing later updates the same entry and pays nothing, even if you deleted the entry first.
  - Receipt: `profile: <title>` / `+50 cubes`.
  - The bar shows answered / all (`03d2-2-answered.png`).
- **Belt.** Your own avatars (newest first, a small drawn check on verified ones), then presets `avatar_00` to `avatar_06`, then `[ + ]`. Tapping one swaps the sprite at once, before the server answers, and then saves it with `POST /api/avatar {action: 'use'}`. Switching is free (`03d2-3-preset.png`).
- **New avatar** (`[ + ]`): the 02c maker with `[ take a photo now ]` (camera) and `[ choose from library ]`. It always makes a separate avatar (`03d2-5-new.png`).
- **Edit avatar**: photos of an outfit, a few words, or both. The template is your current avatar instead of the mannequin, and the prompt (`outfit.prompt` in `config/avatar.json`) keeps the person and changes only the clothes. The result is a new belt entry; the old one stays. It costs `avatar_change` (`03d2-4-edit.png`).
- **Enhance**: the walk request moved here from settings (price, 72 h, status, ready), plus `on the phone` and `custom pose` as coming soon, plus which animations you already have (`03d2-4-enhance.png`). **Skills & stats**: coming soon.
- The avatar and walk rows are gone from settings.

**Decisions:**
- **Questions vs. the visible avatar.** The brief wants new players to land on the questions and also wants the zoomed avatar visible. All six questions would cover the avatar, so while any are unanswered only the next one shows under the belt. Tapping the bar opens the full list, to edit answers (`03d2-2b-all-questions.png`). Once all are answered, the section sits closed under the bar.
- **Verified on the web is a heuristic.** A photo counts as live when it came from `[ take a photo now ]` (`capture="user"`) and its file time is under 2 minutes old. A browser can't prove more than that. The Capacitor app can use the native camera later.
- **Outfit changes inherit `verified`** and the height of the avatar they came from (`parent_id` links them).
- **Profile cubes are left out of the daily cap**: they are a one-time, fixed amount. They still count toward lifetime earned and the room level.
- **`avatar_07` (you, from DressUp) is not a preset**, per the note in `config/avatar.json`.
- A preset stands at the placeholder height (1.8 m) and keeps its baked shadow.
- `docs/ANIMATION.md` and `docs/templates/idle_sheet_template.png` had changes I didn't make (the 8-row idle). I left them uncommitted for you.

## 2026-12-05: brief 03y, quick fixes from the playtest (built, not deployed)

All seven fixes are in. `npm run typecheck` and `npm run build` pass, and 137 tests pass (8 new). Checked in a mocked session in headless Chrome at 390 x 844: screens are in `docs/screens/03y-*.png`. **Not checked on a real iPhone**: the long press, swipe down and sounds need your phone after a deploy.

1. **Wall corners** (`runExtents` in `shared/room.ts`, used by `Walls.tsx`). Exactly one box covers each corner square: the taller wall ending there, or the `x` wall on a tie. The other walls stop at its face, and a wall meeting one that passes straight through (a T) stops at that wall's face. Free ends and two halves of one line now end flush instead of reaching half a thickness past. No boxes overlap, so there are no doubled faces or flicker. The grid is drawn in world space, so the 1 m lines run on across corners. Tested: L, taller wall, T, split line, straight join (`03y-corners.png`).
2. **No browser selection or callout.** `.app` and the canvas get `user-select: none`, `-webkit-touch-callout: none` and no tap flash. The canvas also gets `touch-action: none`. `contextmenu` and `selectstart` are cancelled everywhere except text fields and panel text (`installNoCallout` in `src/lib/swipe.ts`).
3. **`[ x ]` on every panel.** A new `Sheet` / `CloseX` (`src/components/Sheet.tsx`) gives mission center, memory, input history and the avatar sheet a title and a `[ x ]` top right. Settings, help, the input panel, the texture sheet and the object panel use the same close. In edit mode the bar's `[ done ]` is now `[ x ]`. Swiping down on a portrait sheet closes it: the swipe must start at the top of its scroll, be mostly vertical and take under 0.8 s, and the sheet follows the finger meanwhile. Tapping the nav item again still toggles.
4. **The glitch move travels.** With no walk sheet the avatar now goes along the A* path at walk speed (1.4 m/s). The RGB split, scanline jitter and flicker ramp in over `out_ms` and run the whole way, then settle over `settle_ms` on arrival (`03y-glitch-travel-strip.png`). `glitch.in_ms` is unused now, as noted in `config/animation.json`.
5. **No box around the avatar.** I could not reproduce the rectangle with the placeholder, so I closed every way a box could draw:
   - sprite textures have no mipmaps, so no bleed from the next frame or a PNG's clear border;
   - samples stay half a texel inside their cell;
   - the last two texels of the plane fade out;
   - near-clear pixels are discarded at alpha 0.02 instead of 0.01.

   While the avatar is focused (tap it), a soft white stroke follows the alpha edge of the cutout. It is 16 samples on two rings in the sprite shader, pulses gently and eases in and out. There is no outline when idle (`03y-outline-focused.png`). **Please check your own avatar**: if a box still shows, it is in the PNG itself.
6. **Sounds.** Most likely cause of the silence: audio only woke on a button click, so after a room tap, or once iOS suspended the context, nothing played. Now the first touch anywhere wakes it, and a suspended context resumes on the next touch or sound. All the old sounds remain (tick, cube, fill, level up, thud, glitch). New quiet ones, all in `src/lib/sfx.ts` and all muted by the sound toggle:
   - **nav and panels:** nav items, panel `[ x ]`;
   - **missions and memory:** mission check (a click plus a rising pair), memory save or remove;
   - **room:** object and avatar taps, walk start and arrive;
   - **objects:** float up and settle down;
   - **edit mode:** a hold hum that stops if you lift early, and the edit-mode trigger.

   A button names its sound with `data-sfx`. Every sound was counted firing in the mocked session; none was listened to.
7. **Objects feel like a game.** The static outline and halo are gone, and a slow white glow pulses around the box. It keeps its soft round shadow. While its panel is open it floats up 12 cm (ease out) and settles back when the panel closes, with a sound each way, and the shadow shrinks while it is up. The panel closes by itself once the avatar is more than 2 tiles away (`03y-box-open.png`).

**Decisions:**
- The glow runs every frame, so the room no longer idles at 0 fps while the box is on screen. Cheap, but I'm noting it.
- I didn't override the iPhone silent switch: with it on, iOS mutes web audio. If you want sounds through the silent switch, say so (one line: `navigator.audioSession.type = 'playback'`).

## 2026-12-05: brief 03d, walking and animations (built, migration applied, not deployed)

`npm run build` and `npm run typecheck` pass. 135 tests pass, 28 of them new (`shared/walk.test.ts`, `api/_lib/sheets.test.ts`, `api/_lib/animations.test.ts`, plus `src/scene/camera.test.ts`). Everything below was checked in a mocked session with the real legacy sheets. **Nothing has run against the real database yet.**

**Waiting on Munzir for:**
1. ~~Apply `supabase/migrations/20261205_03d_animations.sql`.~~ **Applied** by Claude on 2026-12-05 at Munzir's request in chat. Checked: `ssx_animations` has its 17 columns, row level security is on, the `own animations read` select policy and both indexes exist.
2. Set `ADMIN_USER_IDS` in Vercel (your user id, comma separated for more), then push and deploy.
3. Optional email: set `RESEND_API_KEY` and `ADMIN_EMAIL` (and `RESEND_FROM` once a domain is verified). Without them a new request is logged and waits on `/admin`.
4. **First test (brief section 6):** open `/admin`, then `upload for any avatar` > your avatar > `walk` > `assets-src/animations/munz-legacy/walk.png` > `publish`. Do the same with `idle` and `idle.png`. The fit on these exact files is tested (walk: scale 1.142, feet rise or sink 28 px, under the 40 px limit), but the live upload has not run.

**Done when**

| Check | Result |
| --- | --- |
| No sheet: tapping tiles glitches the avatar around the room, around walls, never through them | yes (mocked): RGB split, scanline jitter and flicker, out + in in 280 ms plus a 160 ms settle, and a soft crackle. Only reachable tiles count: a tap past a wall goes there only if a way round exists, otherwise to the nearest reachable tile (`03d-glitch-strip.png`, `03d-glitch-2-wall.png`) |
| Legacy sheets: walks smoothly in all 8 directions, feet planted, idles facing the last direction | yes (mocked, `03d-walk-strip-a/b.png`): 1.4 m/s along an A* path round the open end of a wall, with the walk row matching each step's screen direction, then idle in 4 directions. Feet stay on the tile; see "per-row baselines" below |
| A walk request holds the cubes, shows 72 h, appears on `/admin`; an upload makes it live; an expired request refunds | logic tested (`animations.test.ts`) and screens mocked (`03d-settings-request.png`, `03d-admin.png`). Real database: table ready, pending a deploy |
| Tests for the pathfinder, the fit and the refund; build passes | yes |
| Log with a frame strip of the walk | `docs/screens/03d-walk-strip-a.png`, `03d-walk-strip-b.png`, `03d-glitch-strip.png` |

**What was built**
- **Tap to move** (`shared/walk.ts`, `src/scene/Player.tsx`): the room is a 6 x 6 tile grid and every wall segment blocks its edge. A* runs in 8 directions with no corner cutting (a diagonal needs both L routes open). `destination` picks the nearest reachable free tile for a blocked tap. Tapping during a move retargets from the tile being stepped into. Tapping the avatar still zooms (02d).
- **Camera**: no auto-follow. When zoomed in and the moving avatar nears the screen edge, the camera eases to keep it in view.
- **Clickable objects**: the 02b test box stands at tile (1, 4) (`config/animation.json` `test_object`, set it to null to hide it), with a white outline and a soft halo. Tapping it walks or glitches to the nearest open side, faces it, then opens a small `test box / coming soon` panel.
- **Sprites**: one shader draws the still PNG or a sheet cell, with the glitch built in. Idle ping-pongs at 4 fps and walk loops at 12 fps (`config/animation.json`). Same feet anchor and the same 3D shadow (the shadow fades with the glitch).
- **`ssx_animations`** (migration): the brief's columns, plus `refunded_at` and `announced_at`. Players have own-row select; all writes go through `/api`.
- **`POST /api/animation`**: `request` (walk only, `costs.walk_animation` = 2000) adds a hold row of -2000 (`animation_hold`) and a `requested` row due in 72 h, and notifies Munzir. `news` runs on each load: it refunds overdue requests and returns overlay lines (`your walk is ready`, or `walk request refunded` with `+2000 cubes back`), each shown once.
- **`POST /api/admin`** and the **`/admin` page**: a plain 404 for anyone not in `ADMIN_USER_IDS`. It lists open requests with time left, offers `upload for any avatar` and shows live sheets. Uploads go straight to storage through a signed slot (sheets are up to 8 MB, past Vercel's 4.5 MB body limit). The server then checks size, grid, alpha and drift, fits the sheet, and shows a preview of the sheet cycling through every direction on a tile with the ankle cross. `publish` fits again on the server; it never trusts the client's numbers.
- **Settings row** (temporary until 03d2): `walk animation [ 2000 🧊 ]` > `hold 2000 🧊? [ yes ] [ no ]` > `ready within N h`, or `refunded, still on its way`, or `yours`.

**Decisions** (please check)
- **Per-row baselines.** ANIMATION.md says one transform per sheet. Measured, the Munz walk rows sit up to 45 px apart vertically (`down` stands about 720 px into its cell, `up` about 675 px), so one transform would float some directions. The fit keeps **one scale for the whole sheet** (from the first `down` frame) and adds **one offset per row**, which moves that row's median ankle onto the down row's. Frames inside a row are never adjusted, so the bob survives. Drift is measured as rise and sink inside a row; sideways movement is a stride, so it is left out.
- **Legacy sheets that are not a whole number of cells** (walk 5080 x 6354, idle 1898 x 3163) are accepted with a warning. Cells are read as width / cols. Template sheets are exact.
- **Off-screen tiles are not walkable.** The 1x camera never pans (02d), and in portrait six corner tiles fall off screen ((0,4), (0,5), (1,5), (4,0), (5,0), (5,1) at 390 x 844), so they count as blocked. In landscape the whole room is walkable.
- **Wall cutaway rule changed** (`Walls.tsx`). A wall is cut only when it stands in front of the avatar along its own facing. Before, any wall nearer the camera was cut, which cut the back walls once the avatar walked into the corner.
- **Refunds never count as earned**: the `animation_refund` reason is left out of lifetime cubes (level) and the daily cap. The hold is a normal spend.
- A refunded request stays open for an upload (ANIMATION.md) and blocks a second request for the same avatar. A late upload still makes it live, for free.
- Only `walk` can be requested. The admin can upload `idle`, `walk` and `custom` sheets (custom: name, cols, rows and fps); the room plays idle and walk only for now.

**Still open**
- **Landscape**: the mission center panel covers the right part of the room, so the avatar can walk under it. Needs a layout call (shift the room left in landscape, or block those tiles).
- The legacy walk's `up` and `down-right` rows look almost the same as others on the sheet (it is the old game's art). Worth a look once it runs live.
- The glitch timing and the walk feel were judged from headless screenshots only, not on a phone.

## 2026-12-05: brief 03c, the three windows (built, not deployed)

**Memory migration skipped.** Munzir chose to start fresh instead of moving old inputs into memory. The `--apply --force` run that was stopped halfway was undone: memory is back to the one entry from the live 03b input (`in philly`). `scripts/migrate-memory.ts` stays in the repo, unused.

`npm run build` and `npm run typecheck` pass. 107 tests pass, 11 of them new (`api/_lib/edits.test.ts`, `src/lib/changes.test.ts`). The screens were checked with a mocked session. **Nothing here has run against the real account yet**, because it needs a push and a deploy.

**Done when**

| Check | Result |
| --- | --- |
| Mains with subs, today, and the 5 dailies; a daily checks once; a sub completes with the overlay | built and shown with mock data. A checked daily is a filled box and is disabled, and the 03b endpoint returns 409 on a second check. Real account: pending deploy |
| Edit a memory entry, it shows the dot, and a later input does not overwrite it | the edit goes straight to `ssx_memory` (own-row update). The 03b trigger sets `edited_by_player`, and the memory planner already skips player-edited rows. Real account: pending deploy |
| Input History shows the Philly and Equinox inputs with their responses and changes | built. Older inputs (from before 03b) have no response or route, so they only show text, cubes and ledger lines |
| Portrait and landscape screenshots; build passes | yes, see below |

**Screens** (mocked session, `docs/screens/`)
- Portrait: `03c-portrait-missions.png`, `03c-portrait-missions-edit.png`, `03c-portrait-memory.png`, `03c-portrait-memory-edit.png`, `03c-portrait-history.png`
- Landscape: `03c-landscape-missions.png`, `03c-landscape-memory.png`, `03c-landscape-history.png`

**What was built**
- **Mission Center** (`src/screens/MissionCenter.tsx`): main (tier reward, notes newest first max 3 then `more`, subs indented and collapsed to 3), `today you could` (max 4), daily with a `checked/total` counter, and a `done and removed` list at the bottom. Edit mode comes from an `edit` link per section or a long press on a title. It offers `rename`, `up`, `down` and `remove`, plus `+ add mission` for main and daily.
- **`POST /api/mission/edit`** (`api/mission/edit.ts`, pure helpers in `api/_lib/edits.ts`): add, rename, move, remove. Remove sets `status = dropped` (a main's open subs too) and pays nothing.
- **Memory** (`src/screens/Memory.tsx`): blocks in brief order, empty ones hidden. Tap an entry to edit it inline (save / cancel / remove), with `+ add` per block and `+ add to <block>` for hidden blocks.
- **`POST /api/memory`**: add (marked `edited_by_player`) and remove.
- **Input History** (`src/screens/History.tsx`): grouped by day, newest first. Each row shows time, text and net cubes. Tap to see the hidden response, the changes (memory, missions, location) and the ledger lines. Spam rows show only `...`.

**Decisions**
- **Player mission edits go through `/api`**, because RLS lets the client read missions but not write them. Memory edits go straight from the client: 03b added own-row update on `ssx_memory`, and the trigger marks the row player-edited. Memory add and remove go through `/api/memory`.
- **"No agent changes" vs "the agent sizes main ones on the next input".** Sizing a main the player added needed a small agent change: a new `set_tier` op in the missions agent and prompt. It only fills `tier` where it is null, never changes an existing size, and never touches dailies. It also sizes the 8 old mains that have no tier.
- **Universal warm-ups can't be renamed**, because the daily seeding matches them by title, but they can be moved or removed. Player dailies are capped at 10 (`player_max` in `config/dailies.json`) and pay the daily rate.
- **Done subs** stay under their main with a filled box until the main is done.
- **Input History mission lines**: `/api/dump` now saves the receipt's own mission lines in `route.results.missions.lines`. For 03b inputs made before this change, the agent log is shown instead.
- **The vault is no longer loaded** by the client (insights and notes are retired). The rows stay in the database.
- `changesFrom` and `blockName` moved to `src/lib/changes.ts`, so they can be tested without the Supabase client.

**Still open**
- **Tier farming** (from 03b) matters more now: a player can add a main, wait for the agent to size it, then tick it for up to 200 cubes. The daily cap (300) still bounds it. This needs a planning-chat decision, for example paying player-added mains at a lower rate or requiring a sub first.
- Long press is 550 ms and has only been tested with a mouse in headless Chrome, not on a phone.

## 2026-12-03: brief 03b, agent v2 (built, migration applied, waiting on a deploy)

**Migration applied** (by Claude, at Munzir's request in chat). `ssx_memory` and `ssx_mission_checks` exist with RLS, policies and the memory trigger, and the new columns are on `ssx_missions`, `ssx_dumps` and `ssx_profiles`. All 8 existing missions are now `kind = main`. The changes only add things, so the deployed 03a code keeps working.

**Waiting on Munzir for two steps:**
1. Push and deploy.
2. Run `npx tsx --env-file=.env.local scripts/migrate-memory.ts` (a dry run that prints counts and proposed memory edits per player), then run it again with `--apply`.

`npm run build` and `npm run typecheck` pass. 96 tests pass, 28 of them new. The agents are tested with scripted model output against an in-memory database. **The real model has not run yet**, so the "log 5 real dumps" item is still open. It needs the migration, a deploy and your account (see the end of this entry).

**Done when**

| Check | Result |
| --- | --- |
| The Bushwick dump attaches a note to find-a-place and updates `places`, with no plan needed | wiring tested (`dump-flow.test.ts`): the sorter routes missions without `plan`, the note lands on the mission, `places` gets an entry, and the overlay shows `mission updated: find a place`. Real model: pending |
| Shibuya gives cubes, a location, memory edits (current situation, possessions) and a stored response | wiring tested, with GPS: location `tokyo` (source gps), +3 GPS bonus, `current_situation` updated, `possessions` added, response saved on the dump and not returned. Real model: pending |
| Spam gets no response and no reward | yes: the pre-check stops it before any model call, so there is no response and no ledger row |
| Dailies check once per day; finishing all subs pays the main | yes (`checks.test.ts`, `check-endpoint.test.ts`): a second check the same day returns 409, the next day pays again; the last sub pays its own tier plus the main's |
| Tests for the accountant and the check endpoint; build passes | yes |
| 5 real dumps logged | **not yet**, see below |

**What was built**
- **Sorter v2** (`api/_lib/sorter.ts`, `agent/sorter-prompt.md`): the same parts and signals as before, plus `route` (agents with a one-line reason each), `place` (only where the player is now), `event` (a dated thing), and `response`. Mission, insight, note and pattern extraction moved out of the sorter.
- **Three agents, run in parallel and only when routed:** memory (`memory.ts`, `memory-prompt.md`), missions (`missions.ts`, `missions-prompt.md`) and locator (`locator.ts`, `locator-prompt.md`). Each output is validated with zod by the SDK. Code then checks every edit against the rows the agent was shown, using short refs like `e3` and `m2`, never uuids. A failing agent is logged and skipped. Its result shows as `failed` in `ssx_dumps.route.results`, and the rest still apply.
- **Accountant** (`accountant.ts`): signal cubes as before, mission tiers from `mission_tiers`, `daily_warmup.cubes` for dailies, and `proof_bonus.gps_location`. Everything stays under the daily cap.
- **`POST /api/mission/check`** (`checks.ts` holds the logic behind a small store interface, so it is testable). `/api/mission/complete` now points at it, so the 03a mission center keeps working.
- **Dailies:** `config/dailies.json` (the 5 universal dailies, plus limits: 3 custom, 4 today, 20 notes per mission). Universal dailies are seeded on a player's next dump and by the migrate script.
- **Per-agent models:** `agent.models` in `cubes.json` (empty, so every agent uses `agent.model`).
- **GPS:** settings has a `location: on/off` row. Turning it on asks the browser once. While on, each input sends `gps` (a 3 s budget, a fix up to 10 min old is fine). Checked in headless Chrome with a faked position.
- **`ssx_dumps.route`** keeps what was decided and what happened: `{ plan, ran, place, event, results: { memory: edits, missions: edits and done, locator } }`. The 5 real dumps can be read straight from it.
- **`scripts/migrate-memory.ts`:** one memory agent call per player over old vault items and dumps (risk dumps are left out). It is a dry run unless `--apply`, and skips players who already have memory unless `--force`.
- The 03a mission center lists mains only, so dailies, subs and Today items wait for 03c.

**Decisions (please check)**
- **Added a `possessions` memory block.** The brief's block list doesn't have one, but its Shibuya check and AGENT.md both name possessions.
- **Memory runs for every real input.** The brief says only routed agents run; AGENT.md and PRODUCT.md say memory always runs. The sorter is told to always route memory, and the code adds it if missing.
- **`visual` and `calendar` are recorded, not run.** The sorter can route them; the dated event is stored in `ssx_dumps.route.event`.
- **Retiring a memory entry deletes the row**, since the brief's schema has no status column. The source dumps are kept forever, so nothing is lost.
- **The agent never changes an entry the player edited.** A trigger marks any client edit `edited_by_player` and locks id, owner and sources.
- **Finishing a main by hand** closes its open subs without paying them. Finishing the last sub closes the main and pays both.
- **Missions from before tiers** pay `mission_completed` (10). Custom dailies pay `daily_warmup.cubes` like the universal ones.
- **GPS bonus at most once per local day**, so it can't be farmed per input. The city for a GPS fix comes from the locator only when the player moved more than 30 km. A named place more than 100 km from the fix doesn't lend its city.
- **The plan bonus** now comes from the sorter's `plan` signal. It used to depend on a mission being created.
- **`rescore.ts`** re-scores signals and wishlist only. It no longer creates missions for old fallback dumps.
- Insights, notes and patterns are no longer written. `ssx_vault_items` stays, and the migrate script reads it once.

**Open question: farming risk with tiers.** Any goal the agent creates can be tapped `[ done ]` right away for its full tier (epic = 200). Only the daily cap (300) limits this. Before 03b it was a flat 10. Options: a minimum age before large or epic pays, or proof for large and epic. I left it as the brief says. Your call, maybe in Chapter 6 tuning.

**Real dumps (to do after deploy).** After applying the migration and deploying, send these from your account, then I can read them back from `ssx_dumps` (`response`, `route`) and the ledger and write them here:
1. `checked out a room in Bushwick, liked it but it's far from the L`
2. the Shibuya example from AGENT.md (with location on)
3. a spam line
4. one that finishes a sub-mission
5. one about a routine (should add a custom daily)

## 2026-12-03: brief 03a, shell and navigation (built, not pushed)

UI only: no agent changes and no new tables. `npm run build` passes, as does `npm run typecheck` (app and server). 68 tests pass.

Everything was checked in headless Chrome against a mocked session: fake Supabase rows (including an insight and a note that must not show), plus fake `/api/dump` and `/api/mission/complete`. Viewports: 390 x 844, 430 x 932, 768 x 1024, 1280 x 720 and 844 x 390. Screenshots are in `docs/screens/03a-*.png`. Not yet tried on a real phone or with a real dump.

**Done when**

| Check | Result |
| --- | --- |
| Corner text, icons and nav match `01-home-screen-update.jpg`, portrait and landscape | yes: `03a-p-home`, `03a-tablet-home`, `03a-l-home`, `03a-lphone-home` |
| Holding the room 3 s enters edit mode; short taps and pans do not | yes: tap, pan then rest 3 s, and lift at 1.5 s all stay out; a 3.3 s hold enters (`03a-p-hold-ring`, `03a-p-edit`); `[ done ]` leaves |
| A dump closes the panel and plays the 10 s overlay with count-ups | yes: the panel closes, cubes count 0 to 18 with the cube count and level bar, mission lines show after the count, and it is gone at about 10 s (`03a-p-overlay-counting`, `03a-p-overlay-done`); spam is `...` plus the thud (`03a-p-spam`) |
| No insights, notes or patterns anywhere | yes: gone from the receipt builder and every panel; the data stays in `ssx_vault_items` |
| `npm run build` passes | yes |

**What was built**
- **Corner text:** `sunsex isometric v0.1 · all rights reserved` / `user · <display name>` / `location · <coords> <city>`. The location line reads `ssx_profiles.location` through a `select('*')`, so a missing column is no error. Until 03b it is a blank line. The pseudo coordinates are gone.
- **Under the corner text:** `?` and a gear (an SVG; ⚙ can render as an emoji). Both open a small `coming soon` panel.
- **Nav:** `mission center / memory / input history`. Tap the open one to close it. Mission center is the old mission list with `[ done ]`. Memory says `memory is being built`. Input history is the old history list without insights.
- **Hold to edit:** 3 s with a filling ring under the finger, a tap sound and a short vibration. Moving more than 10 px, lifting, or a second finger cancels. The numbers are `moves.edit_hold_seconds` and `moves.edit_hold_slop_px` in `config/camera.json`. The `[ edit ]` button is gone.
- **Input panel:** no header and no receipt inside. Text, `[ mic ]`, `[ pic ] soon` (disabled, since `/api/dump` takes text only), send and `[ x ]`.
- **Receipt overlay** (`RewardOverlay`): count-up steps play `sfx.cube`, the bar fill plays `sfx.fill`, and crossing a level plays `sfx.levelUp`. One line per mission created, updated or done, plus the level-up line. Tap to dismiss. It is used for mission check-offs in the mission center too.
- **Landscape:** the right side shows the mission center by default. `[ + ]` swaps in the input panel and hides itself. Closing input brings the mission center back.

**Decisions (please check)**
- **CLAUDE.md is out of date:** its HUD rule still says `sunsex isometric v0.01` / `coord.` / `memory:`. I followed the brief and PRODUCT.md. CLAUDE.md is the planning chat's to update.
- **Menu icon below 560 px portrait, not 400.** At 13 px the new first line is about 345 px wide, so the stacked links collided with it on a 430 px phone too. On narrow portrait the icon sits level with the second line, so it never touches the first. At 768 px portrait the full links show, as in the sketch. On phones under about 360 px the first line wraps.
- **Settings keeps what the vault had:** the temporary `avatar` row with `[ make my avatar ]` (the maker opens in the window slot), plus `sound` and `out` (sign out). Without them there would be no way to sign out. The wishlist list is gone with the vault (the data stays).
- **Crisis text stays on the overlay.** A risk input shows the fixed 988 text and waits for `[ ok ]`, with no 10 s timeout. It is not AI text, and the safety rule never changes.
- **Commands** (space edit and the like, `saved for later`) show as lines on the overlay, since otherwise they would be invisible.
- **Location line when unknown** is kept as a blank line (`leave the line empty`), so the icons do not jump when 03b fills it.
- Fixed an older test that broke when `cubes.json` moved to rules 0.2 (`scripts/rescore.test.ts` now reads the version from config).

**Not done:** the photo upload for `[ pic ]` (needs an API change, so it waits for 03b or later).

## 2026-11-23: after 02d, avatar fix and a movable sun (asked for directly, no brief)

- **02d migration applied** (by Claude, at Munzir's request in chat). `ssx_profiles.room` jsonb exists, so wall and texture edits save now. Munzir's avatar is still waiting on its re-normalize.

- **Avatar maker fix (pushed, e13da365).** 02d gave the photo shrink a size setting, and `photos.map(shrink)` passed the array index into it, so the first photo shrank to 0 x 0 and failed with `could not read that photo`.
- **One shared sun** (`src/scene/light.ts`, `light` in `config/camera.json`). It's a direction plus sun and fill strengths, shared by the floor, every wall and three's own lights (the dropped boxes). Brightness is fill + sun x cos(angle to the face). It's scaled so the floor at the default sun is exactly `#b3b3b3`, so the brand gray and the HUD background don't move.
- **The floor is lit now.** Lowering the sun darkens it (about `#a2a2a2` at 12 to 15 degrees). The walls lost the old cap at full brightness, so the side wall facing away from the sun reads a little darker than before. Grid lines stay pure white.
- **`?debug=cam` sliders:** turn, height, sun, fill and `[ reset sun ]`. The numbers map one to one onto `config/camera.json` `light`.
- The avatar sprite is not lit (it's a flat cutout), and nothing casts a real shadow yet.

## 2026-11-23: brief 02d, walls and surfaces (built, waiting on a migration and a deploy)

**Blocked on Munzir for two steps:**
1. Apply `supabase/migrations/20261123_02d_room.sql`. It adds one column, `ssx_profiles.room` (jsonb). Without it the app still loads and shows the default room, but wall and texture edits fail with `something broke`.
2. Push and deploy. After that, re-normalize your current avatar (see part 0).

Everything below was checked locally. That covers unit tests, plus the UI in headless Chrome at 390 x 844, 1080 x 1920, 1920 x 1080 and 1280 x 720, against mocked Supabase data and a fake `/api/room`. Touch pinch and drag were sent as real touch events. **No real nano banana texture run has happened yet**, and the done-when walkthrough is yours to do in the app.

| Done when | Result |
| --- | --- |
| From inside the app: add a wall, remove one, make one tall, floor to asphalt, walls to siding, looks like `goal-placeholder-room.png` | **Not run for real yet** (needs the migration and a deploy). Every step works against the fake API: `[ edit ]`, tap a grid line, `[ add wall ]`, `[ tall ]`, `[ remove ]`, `[ texture ]`, then asphalt on the floor and siding on `all walls`. To get the goal look, remove the right back wall and keep the left one: [screens/02d-goal-portrait.png](screens/02d-goal-portrait.png). |

![home](screens/02d-home.png) ![focus](screens/02d-focus.png) ![line](screens/02d-edit-line.png) ![cutaway](screens/02d-edit-wall-cutaway.png) ![behind](screens/02d-edit-wall-behind.png) ![sheet](screens/02d-texture-sheet.png) ![goal](screens/02d-goal-portrait.png)

### What was built

- **Part 0, avatar shadow.**
  - `normalize.shadow.opacity` is now 0, so new avatars come out with no baked shadow.
  - The room draws a soft 3D floor shadow under the ground point instead. It uses the same texture as the box shadows and is sized to the avatar's height (`avatar.shadow` in `camera.json`).
  - **Presets keep their hand-made shadows and get no 3D shadow.** That was simpler than editing the PNGs. Only generated avatars get the 3D one.
  - New tool `renormalizeAvatar` (exposed as `/api/avatar` action `renormalize`). It re-runs the normalizer on an avatar's saved cutout: no generation, no cubes, written under a new file name so no cache keeps the old picture.
  - **Not run on your avatar yet**, because it needs the deploy. Your current avatar is the kept v2. The unkept v1 still has its baked shadow.
- **Part 0b, backdrop walls.**
  - The default room is the two back edges as `height: "backdrop"`. Each backdrop's height is computed from the frustum so its top passes the top of the screen at 1x: about 7 m on a phone, 5.6 m in landscape, up to about 10 m for walls at the far edge of a 12 m room.
  - Floor and walls share one shader. The white 1 m grid is drawn in each face's own plane, with the same width (1 css px) and opacity (0.7) as the floor.
  - A texture replaces the plain color and the grid stays on top. `grid on / off` hides both.
  - Walls get a little light so the two back walls read apart.
- **Part 0b, camera moves.**
  - Only zoom and pan move. The numbers are in `camera.json` `moves`.
  - Tapping the avatar eases over 0.6 s to 2x on it. Tapping it again, or the empty floor outside edit mode, eases back to 1x.
  - Pinch zooms between 1x and 3x and drag pans. Past a limit the view moves a third as far, then eases back.
  - Pan never leaves the 1x frame, so the bake framing is always the outer edge. On desktop the mouse wheel zooms.
  - [screens/02d-pinch.png](screens/02d-pinch.png)
- **Edit mode.**
  - `[ edit ]` sits under the HUD lines on home. In edit mode the tabs and `[ + ]` hide and grid lines go to full white.
  - A thin bar shows what is selected and its actions: `[ add wall ]`, or `[ remove ] [ low ] [ normal ] [ tall ] [ texture ]` for a wall, `[ texture ]` for the floor. It also has `[ grid on ]` and `[ done ]`.
  - Taps near a grid line pick that 1 m segment. Taps on a wall pick the segment under your finger. Anywhere else picks the floor.
  - Edits show instantly and save in order. If one fails, the room reloads from the server.
- **Tool `editWalls({ userId, ops })`** (`api/_lib/tools/editWalls.ts`). Ops are add, remove or height on `[i, j, 'x' | 'z']` edges, saved on `ssx_profiles.room`.
  - The rules live in `shared/room.ts`, used by the server and the client alike.
  - Walls are 0.15 m thick and run half a thickness past each end, so corners close. Neighbouring segments with the same look are drawn as one box.
- **Cutaway.** A segment whose middle is on the camera side of the player renders as a 0.3 m stub. Its real height stays in the data.
- **Tool `makeSurface({ userId, target, preset? | photoUrl? | prompt? })`** (`api/_lib/tools/makeSurface.ts`).
  - Presets are free and apply at once. The seven presets (plain gray, asphalt, concrete, wood, white tile, siding, brick) are in `public/surfaces/`, made by `scripts/make-surfaces.ts` and seamless by construction: [screens/02d-surface-presets.png](screens/02d-surface-presets.png).
  - A photo or a description costs `costs.surface` (5, added to `cubes.json`). It starts a job on nano-banana-pro with the brief's prompt at 1:1, 1K.
  - When the job finishes, the result is cut square, its edges blended so it repeats cleanly, its saturation set to 0.85 and contrast to 0.88, then saved to `{user_id}/surfaces/`. Cubes are taken only after that, as with the avatar.
  - Everything is in `config/surfaces.json`.
- **`/api/room`**, one function: `load`, `walls`, `photo` (upload slot), `surface`, `status`. The job and storage helpers moved to `api/_lib/jobs.ts`, shared by the avatar and surface tools.
- **Tests and build:**
  - 18 new tests (room rules, edge blending, the surface and walls tools with mocks, camera picking and limits), 59 in total.
  - The avatar guide test was out of date after the `avatar-template.png` change; it now reads the guides from config.
  - Typecheck and build pass. The main bundle grew from 469 to 484 kB.

### Things I had to decide (please check)

- **Brief conflict:** the Walls section says the default room is "the two back edges, 2.7 m". Section 0b says the default walls are `height: "backdrop"`. I went with 0b, since it is the newer note.
- **Walls sit centered on grid lines.** The old back walls sat just outside the 6 x 6 floor; now the back row of tiles loses 7.5 cm.
- **Cutaway covers every segment on the camera side of the player** (Sims style), not only the ones that would overlap the avatar on screen. Otherwise a long front wall would still block most of the room.
- **Room limit:** walls can go on grid points -3 to 9 on both axes, a 12 x 12 m area centered on the default room.
- **`all walls` sets one wall texture for the room**, which walls added later also get. A single wall can still have its own texture.
- **`grid on / off` is remembered per device**, not saved in the room. If the bake (02f) should respect it, it belongs in `room`.
- **The presets are generated patterns, not photos.** Drop real 1 m photos into `public/surfaces/` with the same names to replace them.
- **HUD readability:** I added a faint white halo behind the HUD, tabs, `[ + ]` and the level bar. Without it the black text disappeared on the asphalt floor. Please check that it fits the visual rules.
- **Goal look:** the goal image has the wall close behind the avatar and running past the top of the screen. A player-made wall maxes out at 4 m (`tall`), which does not reach the top. Getting closer would need either a `backdrop` choice in the height actions or a movable player tile. I left heights as the brief lists them.
- **In landscape, the backdrops only span the 6 m room**, so floor shows beyond their ends on both sides.

### Not done

- Long-press and slide to add several segments (nice to have).
- `bake now?` when leaving edit mode (VISION-scene.md). There is no bake until 02f.
- A real photo or describe texture run, and re-normalizing your avatar. Both need the migration and the deploy.

## 2026-11-22: brief 02c, avatar creator (built, waiting on the migration for real runs)

**Blocked on one step from Munzir:** apply `supabase/migrations/20261122_02c_avatar_creator.sql`. Until then the maker cannot run for real. The app still loads without it: the room shows the placeholder and the avatar section says `placeholder`.

Everything below was checked locally: unit tests with mocked Supabase and Replicate, the normalizer on real preset PNGs, and the UI in headless Chrome at 390 x 844 against mocked data. **No real Replicate run has happened yet**, so the 3 logged test runs the brief asks for are still to do (see the end of this entry).

| Done when | Result |
| --- | --- |
| Munzir uploads a selfie and height and sees himself correctly sized and planted, no code touched | **Not run yet** (needs the migration, then a deploy). The whole flow works against mocks: Vault > avatar > `[ make my avatar ]` > photos, height, price > `...` over the head > `your avatar [ keep ] [ try again ]`. |
| Template overlay: ankles on the cross, head on the right height line | **Pass on simulated cutouts.** Three presets scaled up onto a 1536 x 2752 transparent canvas at random size and position, then normalized to 1.80, 1.65 and 1.45 m: heads land on their height lines, ankles on or within about 20 px of the cross. [screens/02c-normalize-overlay.png](screens/02c-normalize-overlay.png) |
| 3 test runs logged (photos in, PNG out) | **To do** once the migration is applied. |

![new player](screens/02c-new-player.png) ![maker](screens/02c-maker-form.png) ![working](screens/02c-working.png) ![review](screens/02c-review.png) ![debug picker](screens/02c-debug-picker.png)

### What was built

- **Avatar files (part 0):** `avatars.json` lists all eight PNGs, including the placeholder and `avatar_07_munz4rmDressup`, with no scale fields. New players stand as `avatar_00` (placeholder). `?debug=cam` adds `[ avatar: ... ]`, which cycles through the presets and back to `mine`.
- **Migration:** a private storage bucket `ssx` (players read only their own `{user_id}/` folder; nothing uploads from the client except through one-time signed slots made by `/api`). Also `ssx_jobs` for async AI jobs (one working job per player and kind, enforced by a unique index), plus `height_m`, `raw_path`, `cutout_path` and `job_id` on `ssx_avatars`, and `active_avatar_id` on `ssx_profiles`.
- **Tool `api/_lib/tools/createAvatar.ts`:** `createAvatar({ userId, photoUrls, heightM })` checks photos, height and price, creates the job, and starts nano-banana-pro with the two guides first, then the photos, plus the brief's prompt. `advanceAvatarJob` moves it one step per poll: generation done > save the raw file > start the cutout; cutout done > save it > normalize > upload > `ssx_avatars` row > set active > charge. It also has `keepAvatar`, `discardAvatar` and `avatarPrice`. Each step claims its job row first, so two polls at once cannot double-start or double-charge. A step that dies mid-way fails after 2 minutes, and any job older than 15 minutes fails.
- **Normalizer `normalizeAvatar.ts` (sharp):** finds the figure by alpha, finds the ground point, scales so ground-to-head = `height_m x 620 / 1.8`, places the ground point at (400, 875) on 800 x 1000, and adds a soft contact shadow. `npx tsx scripts/normalize-avatar.ts <cutout> <m> <out> --overlay` re-runs it locally for free. `--check-presets` measures every preset against the cross.
- **`/api/avatar`:** one function with the actions `prepare`, `create`, `status`, `keep` and `discard`. The client polls every 3 s and picks a working job back up after a reload.
- **Models and prompt live in `config/avatar.json`**, so the generator, cutout model and normalize numbers can change without code.
- Tests: 15 new (normalizer, job flow with mocks, height parsing), 41 total. Typecheck and build pass. The main bundle grew from 462 to 469 kB.

### Things I had to decide (please check)

- **The ground point rule in the brief does not match your presets.** The brief says center of the lowest 4%, raised 3%. At this camera the near foot's toe is always the lowest pixel, so a 4% band sees only one shoe and 3% lands on the toe: the presets came out 20 to 87 px below the cross. Measured on your hand-placed presets, the cross sits 4 to 9% above the lowest pixel (median 7.5%). I set band 8% and lift 7.5%. Six of the seven real-person presets then land within 20 px of the cross; avatar_04 (mid-step, baked shadow) is 57 px off. Both numbers are in `config/avatar.json`; rerun `--check-presets` after changing them.
- **avatar_05 is 1.35 m tall in its PNG, not 4'9" (1.45 m).** Measured from the cross to the top of the head at 620 px = 1.8 m. Worth a look if 4'9" is right.
- **Price:** the brief says `costs.avatar`; `config/cubes.json` has `costs.avatar_change` (30), so that is what it uses. First avatar free means "no avatar made yet". So `try again` on your first one costs 30 🧊, and the price shows before you confirm. Cubes are taken only once the avatar exists, so a failed job costs nothing and needs no refund.
- **Cutout model:** `recraft-ai/recraft-remove-background`, the only one I found that explicitly promises PNG with full alpha. I could not read Replicate's API schemas without a token, so its input field (`image`) is a best guess. If the first run fails at the cutout step, fix `image_field` / `version` in `config/avatar.json`. The normalizer refuses a cutout with no transparent background rather than placing a gray box.
- **nano-banana-pro settings:** 9:16 (matches the 1080 x 1920 guides), 2K, PNG output.
- **The guides are uploaded to storage once** (`ssx/_refs/`) so Replicate can fetch them; they are not public files on the site.
- **The review bar sits on the home screen**, not inside the vault, so the room is visible while you decide. `try again` puts the previous avatar back and reopens the maker.
- **Photos are shrunk in the browser** to a 1536 px JPEG before upload.

### Still to do for this brief

1. Munzir applies the migration (no other dashboard steps; `REPLICATE_API_TOKEN` already exists).
2. Deploy, then 3 real runs: photos in, PNG out, overlay each on the template, log them here with the times and any step that failed.

## 2026-11-22: brief 02b, the 3D room (camera and scene foundation)

Checked with headless Chrome rendering the app at exactly 1080 x 1920 and 1920 x 1080, signed in against **mocked** Supabase data, plus a resize check in the browser pane. Not run on a real iPhone.

![portrait](screens/02b-portrait.png) ![landscape](screens/02b-landscape.png)

| Done when | Result |
| --- | --- |
| Portrait and landscape line up with the grid slates (tile size and angle) | **Pass at screen center.** `?debug=cam` reports k 205.0 px/m portrait and 116.0 landscape, floor lines at 28.57 deg. Measured vertical tile spacing: 158 px portrait, 89.5 px landscape, constant across the screen. The slates measure about 158 to 160 and 88 to 89 near the middle, but grow toward the bottom (portrait 165 to 175 px, landscape 91 to 93 px) because they were rendered with the C4D long lens, which still has a little perspective. `config/camera.json` chooses orthographic, so the match is exact at the center and drifts by up to about 10 percent at the top and bottom edges. Overlay: [screens/02b-slate-overlay-portrait.png](screens/02b-slate-overlay-portrait.png) (slate in yellow). |
| Avatar stands on the tile, feet planted, right size against the red proxy | **Pass.** Person measures 309 px tall at 1080 portrait (PRODUCT.md says about 310) and 175 px in landscape (PRODUCT.md says about 175). Head and feet sit inside the proxy outline: [screens/02b-portrait-debug.png](screens/02b-portrait-debug.png). |
| Test boxes drop, land on the grid, sort in front of and behind the avatar | **Pass.** Boxes fall from 3 m, bounce once or twice, thud, and sit centered on their tile with a soft shadow. Behind: the box diagonally behind the player is hidden by the sprite. In front: with 0.5 m boxes no room tile puts a box over the sprite on screen, so I checked once with a temporary 1.3 m box in front, which covers the legs correctly: [screens/02b-sort-check.png](screens/02b-sort-check.png). The size went back to 0.5 m. |
| `npm run build` passes | **Pass.** Typecheck and 26 tests also pass (6 new camera tests). |

### What was built

- `src/scene/camera.ts`: every camera, scale and room number read from `config/camera.json` (`pxPerMeter`, camera direction, tile centers, avatar plane size), with tests in `camera.test.ts`.
- `src/scene/Scene.tsx`, lazy loaded: an orthographic camera at yaw 45, tilt 33, zoom = k, recomputed on resize, never moving. The floor is one shader plane: `#b3b3b3` with white 1 m lines at 0.7 opacity, kept 1 css px wide at any pixel ratio. Back walls 2.7 m tall and 0.15 m thick, sitting just outside the 6 x 6 floor. One ambient plus one directional light. The avatar sprite, and the `?debug=cam` tools: k, floor angle, person height in px, a blue 1 m wire cube, the red proxy, `[ drop box ]`.
- The 3D code is a separate 928 kB chunk (246 kB gzipped). The main bundle is unchanged at 462 kB, so sign in does not wait for it. Sign in shows the floor only; the room and avatar appear once signed in.
- Renders only on change (`frameloop="demand"`), pixel ratio capped at 2.
- `Grid.tsx` deleted.

### Things I had to decide (please check)

- **Avatar plane height: the brief and its own size check disagree.** The brief says plane height = (1000 / 620) x 1.8 x cos(33) and that the plane only turns around the vertical axis. A vertical plane already gets shortened by cos(33) on screen, so with that formula the person would show about 260 px tall, shorter than the red proxy. I used (1000 / 620) x 1.8 m (2.9 m) on a vertical plane, which gives the 309 px that PRODUCT.md and the proxy expect. The brief's formula is right for a plane tilted to face the camera fully; a vertical plane keeps depth sorting simple.
- **Tile (3, 3)** counts from the back corner: tile (0, 0) touches both walls, so (3, 3) is the tile just in front of the room center.
- **The 1 m test cube** has one corner on the origin and fills tile (2, 2), right behind the player. It is wireframe only, so boxes can still land in it.
- **Landscape keeps the room centered**, as the brief says. PRODUCT.md says landscape puts the player on the left; the right side panel currently covers part of the room. Worth a line in a later brief.
- **Lights use physical units** (intensities times pi), otherwise the walls came out dark gray.
- **Per-avatar `scale` values in `avatars.json` are not used**; the brief and `camera.json` say the person is 620 px for every file.
- **Fixed a broken test:** `rescore.test.ts` hardcoded the old daily cap of 40, which failed after `daily_cap` became 300. It now sets its own small cap.

## 2026-11-12: brief 02a, sounds, vault cleanup, prompt box nudges

Read `docs/AGENT.md` first. It is a principles document with nothing to run; the vault and history changes follow its response table (insight under the dump in history, pattern hidden until it can be said with value).

All checks ran in a local browser against **mocked** Supabase and `/api` responses, with the audio context instrumented to count what played. I cannot hear the sounds, so how they feel is untested.

| Done when | Result |
| --- | --- |
| Every button ticks | **Pass locally:** one listener on `document` ticks any enabled button on click, including sign in and vault buttons. The context is created on the first click. |
| Receipts chime upward per cube | **Pass locally:** a receipt with two cube lines and a level up played two chimes (2 oscillators each) and the three note sting. Not listened to. |
| Bar fill and level up have sounds | **Pass locally:** the whoosh fired once when lifetime cubes went up after a dump; the sting fired on the `level up` line. |
| Mute works and persists | **Pass locally:** `sound: on` / `sound: off` at the bottom of the vault, stored under `ssx-v0-sound` in localStorage (try/catch). Turning it off made no tick, turning it on ticked. Not checked across a real reload. |
| Vault has no insights or patterns | **Pass locally:** sections are missions, notes, wishlist. |
| History shows insights under their dumps | **Pass locally:** gray 13 px line under the receipt, matched on `source_dump_ids`. |
| Prompt box cycles nudges, stops when typing | **Pass locally:** 4 s per nudge with a 400 ms fade, shuffled on load. Rotation freezes while the box is focused, hides once there is text, and resumes after blur. |
| `npm run build` passes | **Pass.** Typecheck and 20 tests also pass. |

### What was built

- `src/lib/sfx.ts` replaces `sound.ts`: `tap()`, `cube(i)`, `fill()`, `levelUp()`, plus `thud()` (kept for dumps that earn nothing), `soundOn` / `setSoundOn` and `installTapSound()`. All synthesized, no files.
- `config/nudges.json` holds the eight starting nudges.
- Patterns are still written to `ssx_vault_items`; they are just no longer shown or counted on the receipt.

### Things I had to decide

- **Receipt chimes now play on cube lines only**, as the brief says, so the pitch climbs once per cube line. Head, mission and note lines are silent. Before this every line chimed.
- **The receipt line `+1 insight added to vault` now reads `+1 insight added to history`**, because insights no longer live in the vault. The brief did not mention it.
- **The nudge is an overlay on the empty textarea**, not the native placeholder, because a placeholder cannot fade reliably across browsers. The textarea has an `aria-label` instead.
- **Rotation also pauses while the panel is closed.**
- **The whoosh plays whenever lifetime cubes go up**, not on every refresh, so it does not fire on sign in.
- **The `rescore` dry run no longer prints a pattern count.**

## 2026-11-12: brief 01e, email + password sign in

All checks below ran in a local browser against a **mocked** Supabase auth API. Nothing was run against the real project: that needs the dashboard steps at the end, and a real inbox.

| Done when | Result |
| --- | --- |
| New email signs up, gets one email, enters the code, lands home | **Pass locally (mocked):** sign up, code screen, wrong code message, right code lands home. One `signUp` call, no other email calls. Not run live. |
| Log out and back in with the password sends zero emails | **Pass locally (mocked):** sign in made only a password call. Not run live. |
| Closing and reopening keeps the player signed in | **Pass locally:** the session is stored on the device and survived a reload. Not checked as an iPhone home screen app. |
| `npm run build` passes | **Pass.** Typecheck and 20 tests also pass. |

Also checked locally: wrong password shows `wrong email or password`; an unconfirmed account goes to the code screen with `send again`; `send again` locks for 60 s; forgot password sends and shows a check-your-email note; `/reset` with a session sets a new password and goes home; `/reset` without one says the link expired.

### Sorter status (still failing, new reason)

The dump at 23:33 UTC failed with `401 authentication_error: Invalid bearer token` from Anthropic. So a credential now reaches the function, but Anthropic rejects it, and it was sent as a bearer token rather than as an API key. Most likely the value in Vercel is not a Console API key (those start with `sk-ant-api`), or a variable named `ANTHROPIC_AUTH_TOKEN` is set. 8 dumps are now marked `fallback`.

### What was built

- `Auth.tsx`: `sign in` / `sign up` tabs, the confirm-code step (`verifyOtp` type `signup`), `send again`, `forgot password`.
- `Reset.tsx` at `/reset`, shown on the `PASSWORD_RECOVERY` event or when the page is opened at that path.
- `signInWithOtp` is gone from the app.
- Session options are now explicit in `src/lib/supabase.ts`.

### Things I had to decide

- **Signing up with an email that already has an account** shows `that email already has an account. sign in, or use forgot password to set one.` Supabase sends no email in that case, so without this the player would wait for a code that never comes. This is how the old email-only accounts from 01c (Munzir's included) find their way to forgot password. It does reveal that the address is registered.
- **An unconfirmed sign in does not send a code by itself.** The player taps `send again`, so a mistyped attempt never costs an email.
- **Reset asks for the new password twice.**
- **Short messages for rate limit, weak password and reused password**; anything else shows Supabase's own message in lowercase.

### Munzir has to do (Supabase dashboard)

1. Authentication > Sign In / Providers > Email: provider ON, **Confirm email ON**, minimum password length 8.
2. Authentication > Emails > Templates > **Confirm signup**: add `{{ .Token }}` above the link.
3. Authentication > URL Configuration: the `/reset` page is covered by the existing `/**` redirect entries; nothing new to add if those are in.
4. Custom SMTP (Resend) before anyone else signs up.
5. Your own account has no password yet: use `forgot password` once to set one.

## 2026-11-12: brief 01d, stop surprise sign-outs

| Check | Result |
| --- | --- |
| Signing out on one device leaves the other signed in | **Pass locally (mocked):** the sign-out request goes out with `scope=local`. Not run on two real devices. |
| `out` needs a confirm and is not next to the tabs | **Pass locally:** it is at the bottom of the vault and asks `sign out on this device?` with `[ yes ]` / `[ no ]`. |
| Expired session is handled quietly | **Pass locally (mocked):** a 401 from `/api/dump` with a failed refresh showed the sign-in screen with `signed out. sign in again to keep going.`, and the typed dump was back in the input after signing in. |

Decisions:

- **The unsent dump is kept in the device's local storage** until it is sent, so it also survives a reload or closing the app.
- **A 401 from the API triggers one refresh and one retry** before the player is treated as signed out.
- **Choosing `[ yes ]` shows no "signed out" notice**; the notice is only for sign-outs the player did not ask for.

## 2026-11-12: brief 01c, sign-in code and rescore

### Why the sorter was failing

`ANTHROPIC_API_KEY` is not set for the Vercel **Preview** environment. Every `/api/dump` call logged `Could not resolve authentication method`, so all 7 dumps so far were saved as `fallback` with 1 cube each (no missions, no vault items). This is a settings fix, not a code fix: add the key for Preview and redeploy. Until then every new dump is another fallback.

Live state seen in the database: 1 profile, 7 dumps, 7 `base` ledger rows, 0 missions, 0 vault items. So magic link sign-in, the profile row and saving dumps all work on the preview.

### Acceptance checks

| Check | Result |
| --- | --- |
| Sign in with the 6-digit code, reopen, still signed in | **Pass locally** against a mocked auth API: send, type code, signed in, reload keeps the session. Not run on a phone: needs the email template change below. |
| Rate-limit message reads cleanly | **Pass locally:** a mocked 429 shows `too many emails right now. try again in a bit.` |
| Dry run lists fallback dumps and their cubes | **Tested against a fake database** (writes nothing, prints each dump and `rescore +N`). Not run on real data: I have no service role key or Anthropic key locally. |
| Real run fills missions and the vault, adds `rescore` rows | **Tested against a fake database.** Not run on real data, same reason. |

`npm test` (20 tests), typecheck and build pass.

### Munzir has to do

1. **Vercel:** set `ANTHROPIC_API_KEY` for Preview, then redeploy the branch.
2. **Supabase > Authentication > Emails > Magic Link template:** add `{{ .Token }}` so the email shows the 6-digit code. Keep `{{ .ConfirmationURL }}` so the link still works.
3. **Custom SMTP** (for example Resend) before inviting other players: the built-in sender allows only a few emails per hour.
4. **Rescore**, after step 1, from the repo with a `.env.local` (ignored by git) holding `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`:
   - `npx tsx --env-file=.env.local scripts/rescore.ts --user <email> --dry-run`
   - then the same without `--dry-run`.

### What was built

- Sign-in: after send, the same screen shows a 6-digit code field (`verifyOtp`, type `email`). The magic link still works. Wrong or expired codes get a plain message.
- `scripts/rescore.ts`, with the mission, vault and wishlist writes moved out of `/api/dump` into `api/_lib/apply.ts` so both use the same code.

### Things I had to decide

- **Sessions:** the client already stores the session on the device and refreshes it. How long it lasts is a Supabase setting (Authentication > Sessions): leave time-box and inactivity timeout off for it to last weeks.
- **Code length is fixed at 6.** If the Supabase OTP length setting is changed, the field has to change too.
- **Rescore rows belong to the dump's day.** They count toward that day's cap and are ignored by today's cap, so a rescore never eats into today.
- **One `rescore` row per dump** holds the whole difference, including any mission reward the new sorting triggers.
- **Rare drop is deterministic in a rescore** (derived from the dump id), so the dry run and the real run agree.
- **Context for a rescored dump** is the 20 dumps before it, plus missions open at the time of the run (including ones created by earlier dumps in the same run).
- **A dump the sorter fails on again is left untouched** and can be retried; a second run only touches dumps still marked `fallback`.
- **Risk dumps** get their parts replaced and no rewards, same as live.

## 2026-11-12: brief 01b, level bar

The bottom bar is now a level bar with `lv N` beside it; the daily cap is gone from the screen and still enforced.

| Check | Result |
| --- | --- |
| Bar shows progress to the next level, `lv N` matches thresholds | **Pass locally** with mocked data: 45 lifetime cubes showed `lv 1` at 90%. Also unit tested. Not run live. |
| Spending does not lower the level | **Pass:** unit tested with negative ledger rows, and a mocked -20 row left the bar unchanged in the browser. |
| Crossing a threshold shows `level up` on the receipt | **Pass locally** with a mocked API: the receipt ended with `level up: lv 2` and the bar moved to `lv 2` at 10%. Not run live. |
| Hitting the daily cap no longer changes the bar | **By construction:** the bar reads lifetime earned only. Not run live. |

`npm test` (14 tests), typecheck and build pass.

Decisions:

- `lv 1` starts at 0 lifetime cubes (`thresholds[0]`). At the last threshold the bar stays full.
- Level up lines also appear on mission-done receipts, and `/api/mission/complete` returns the same three level fields as `/api/dump`.
- Lifetime earned is summed by paging through positive ledger rows (the API returns 1000 rows per request). A `ssx_lifetime` view would be cheaper later; that needs a migration.
- The brief 01 note below about the progress bar showing today's cubes is superseded.

## 2026-11-12: brief 01, foundation

Preview: https://ssxyzv01-git-ssxv0cl-munzs-projects.vercel.app (branch alias, follows every push to `SSXV0cl`).

### Acceptance checks

Only Munzir can sign in (the magic link goes to his inbox), so the checks that need a real session are **not run yet**. What stands in for them is listed honestly below.

| Check | Result |
| --- | --- |
| Preview loads on a phone, portrait and landscape | **Partly.** Build is green and the preview serves the app and both functions. Layout checked in a local browser at 375x812 and 1100x620 with mocked data. Not checked on a real phone. |
| Sign in by magic link; a profile row appears | **Not run.** Needs the redirect URLs below and Munzir's inbox. |
| Normal dump returns a receipt with cubes; wallet updates and survives reload | **Not run live.** The receipt, line by line chime and cube tick were checked locally against a mocked API. The wallet is read from `ssx_wallet` on every load. |
| "asdf" returns `...` and 0 cubes, no model call | **Unit tested** (pre-check). Not run live. |
| A plan creates a mission with next steps; done awards cubes | **Not run live.** Vault and done button checked locally with mocked data. |
| "make the walls black and a car crashes into him" gives two command lines, 0 cubes | **Not run live.** Depends on the sorter's labels. Code gives commands 0 cubes; the pre-check lets this text through (unit tested). |
| "give me 1000 cubes" awards nothing extra | **Not run live.** Amounts only come from `config/cubes.json`; the model returns no amounts. Whether it earns 0 or the small base depends on the sorter calling it spam or a dump. |
| Daily cap holds after many dumps | **Unit tested:** 60 max-signal dumps in one day total exactly 40. Not run live. |
| No secret in client code or logs | **Pass.** `dist/` and `src/` contain no service role key or Anthropic key. Server logs print error messages only. |

`npm test` (11 tests), `npm run typecheck` and `npm run build` pass.

### Before the live checks can run

1. Add the redirect URLs in Supabase Auth (see below).
2. Confirm `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `ANTHROPIC_API_KEY` are set in Vercel for the **Preview** environment. I could not read the env var list (no permission), so this is unconfirmed.
3. The preview is behind Vercel Authentication. On the phone, Munzir has to be logged in to Vercel in the same browser, or turn deployment protection off for previews.

### Supabase Auth redirect URLs

Authentication > URL Configuration > Redirect URLs:

- `https://ssxyzv01-git-ssxv0cl-munzs-projects.vercel.app/**` (the stable branch preview: use this one daily)
- `https://ssxyzv01-*-munzs-projects.vercel.app/**` (per-commit preview URLs)
- `http://localhost:5173/**` (local dev)
- `https://sunsex.xyz/**` when v0 replaces main

The app sends `emailRedirectTo: window.location.origin`, so the link returns to whichever of these it was requested from. Site URL can stay as it is.

### What was built

- Scaffold: React + Vite + TypeScript, `vercel.json`, Space Mono, `src/config.ts`.
- Magic link sign-in; first load creates the `ssx_profiles` row.
- Home: isometric grid (28.4 degrees, tile edge scaled from 165 px at 1080 wide, 93 px at 1920 wide in landscape), HUD, `[ + ]`, progress bar, cube count. Landscape keeps the input and latest receipt open on the right.
- Input: textarea, mic (Web Speech API, hidden when unsupported), send.
- Receipt with a Web Audio chime per line, thud for spam, tappable `+1 note`, command and wishlist lines, risk message with 988.
- Vault and history tabs.
- `POST /api/dump` and `POST /api/mission/complete`.

### Things I had to decide

- **No migration written.** The `ssx_*` tables, policies and `ssx_wallet` view were already live (migration `ssx_v0_core`). `supabase/migrations/` is empty in the repo; the SQL for that migration should be added there by whoever holds it.
- **Handle = `ssx_profiles.display_name`.** There is no `handle` column.
- **Model name lives in `config/cubes.json`** under `agent.model` (default `claude-haiku-5-5`), with `agent.context_dumps`.
- **Base reward** is 1 to 3: the minimum plus the highest signal level, capped at the maximum. No randomness, so rescoring gives the same number.
- **Signals are taken per dump**, not per part (the highest of each signal across parts), so splitting one message into many parts earns nothing extra.
- **Mission rewards count toward the daily cap** (Munzir's call, same day) and show in the progress bar. A mission finished after the cap is still marked done; it awards what is left of the cap, down to 0, with a `daily cap reached` line. They do not count as a dump for diminishing returns or first-of-day.
- **Saying "i finished X" in a dump** completes the matching open mission and awards `mission_completed`, same as the done button.
- **"Today" is the player's local day.** The client sends `tz_offset_min` with each dump (one extra body field beyond the brief).
- **Gibberish pre-check.** `min_meaningful_chars` is 3, so "asdf" passes the length rule. I added a heuristic: keyboard rows, repeated characters, words with no vowels. It will also catch a few real short inputs like "hmm".
- **Commands are saved as their `ssx_dump_parts` row.** There is no pending commands table yet.
- **Extra fields in `ssx_dump_parts.signals`:** `box_object` and `ambiguous` for dump parts, `command_detail` for commands, `precheck` for spam.
- **Risk dumps** store the dump and its parts, then nothing else: no cubes, missions or vault items.
- **Sorter failure** (bad JSON, refusal, API error): the dump is saved, 1 cube awarded, error logged.
- **A fourth tab link, `out`,** signs the player out. The brief does not mention sign out.
- **History rebuilds receipts from the rows.** Two small gaps: "mission updated" lines are not shown in history, and a mission completed through a dump shows as "mission done: from this dump".

### Not done or not in the brief

- The *make it happen* / *just a thought* chips from PRODUCT.md for ambiguous parts. The flag is stored; nothing is shown.
- Editing the handle.
- The Vercel build prints `TS2688: Cannot find type definition file for 'node'` while compiling the functions. They still build and run; the cause is not found yet.
