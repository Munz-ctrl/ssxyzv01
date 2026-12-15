# Avatar animations (idle, walk, custom)

Decided Dec 5. Walk and custom animations are part of v0 as a premium unlock. AI sprite generation comes later; until then Munzir builds sheets by hand and uploads them.

## Sheet format
- **Frame = the avatar file spec**: 800 x 1000 px, transparent, ground point (ankle center) at (400, 875), 620 px = 1.8 m above it. A frame drops into the room exactly like the still avatar.
- **Idle sheet**: 3 columns (frames) x 8 rows (same 8 directions as walk), 2400 x 8000 px. (Changed Dec 5 from 4 rows: grid moves read as diagonals on screen, so a 4-direction idle would snap after every walk. 4-row legacy sheets still import; missing diagonals fall back to the nearest row.)
- **Walk sheet**: 8 columns x 8 rows (`down, up, left, right, down-right, up-right, up-left, down-left`), 6400 x 8000 px.
- **Custom** (later poses like "on the phone"): N columns x 1 to 8 rows, same frame size; name, frame count and fps in its row.
- Row order matches the old iso game, so its sheets import as they are.
- Templates with the cross and the 1.8 m line in every cell: `docs/templates/idle_sheet_template.png`, `docs/templates/walk_sheet_template.png`.
- Directions are **screen** directions (down = toward the camera). The player's facing is picked from the screen angle of movement in 8 octants, like `facing8FromAngle` in the old game.

## Delivery size
Masters are made at 800 x 1000 per frame. The app serves a half-size WebP copy (400 x 500 per frame) generated on upload, so a walk sheet stays light on phones.

## The pose rig (Munzir builds once, in C4D)
- A mannequin matching the placeholder avatar (red sunsex tee, red socks), rigged with Mixamo's auto-rig.
- Mixamo clips: idle and walk first; then on the phone, celebrate, pick up a box, wave.
- Camera SSX_CAM_v1 (tilt -33, long lens). The character turns in 45 degree steps for the 8 directions; the camera never moves.
- Renders: 800 x 1000 frames, ankles on the template cross (400, 875), 1.8 m = 620 px, transparent, no shadow.
- Two outputs from the same rig:
  1. **Pose-guide sheets**: flat two-tone figure (left limbs one color, right limbs another) for idle, walk and each extra, plus a short **guide clip** per direction (the loop as video).
  2. **Default mannequin sheets**: the same renders, textured. Every new player starts with a full walk and idle.

## Making a player's sheets (v0 pipeline, not a future idea)
Per player and per avatar, run from the admin page:
1. For each direction: an image-to-video model with motion control takes the player's avatar image plus that direction's guide clip and returns a short walk (or idle) loop in the same motion. (Model to confirm on first test: a Kling motion-control model via Replicate, or Higgsfield motion transfer.)
2. The server pulls the frames that match the guide's frame times, cuts each one out, and assembles the sheet.
3. The one-time fit below lines it up; the admin preview shows it walking on a tile; `publish` makes it live.
Target: about 8 short generations per player instead of 64 hand-made frames. Manual frame editing stays possible for fixes.

## Timing
- Idle: 3 frames, about 4 fps, ping-pong. Walk: 8 frames, about 12 fps, loops while moving. Walking speed about 1.4 m per second. All in `config/animation.json`.

## Importing sheets that are not on the template
Old sheets (like `assets-src/animations/munz-legacy/`, frames 634 x 793) are fitted once per sheet, not per frame: find the ankle point and head height on the first frame of the `down` row, compute one scale and offset, apply it to every frame. Per-frame fitting would erase the natural bob of a walk.

## Premium flow (manual for now)
1. My Avatar > Enhance > `walk animation` (and later custom poses). Price in `config/cubes.json` (`costs.walk_animation`, start at 2000) or the paywall when it exists.
2. Confirm: cubes are held, a request row is created with `due_at = now + 72 h`, the player sees `ready within 72 h`.
3. Munzir gets an email and sees the request on the admin page.
4. He makes the sheet from the templates (from the player's avatar), uploads it on the admin page; the app fits and checks it (size, frame count, alpha, ankle drift).
5. The animation goes live for that avatar; the player gets a receipt overlay line `your walk is ready`. If the 72 h pass without an upload, the cubes are refunded and the request stays open.

## Delivery size
Masters at 800 x 1000 per frame. The app serves a half-size WebP copy (400 x 500 per frame, a walk sheet 3200 x 4000) made at upload, so phones stay smooth.

## The reference rig (Munzir builds once, in C4D)
- A mannequin matching the placeholder avatar (red sunsex tee, red socks), rigged with Mixamo's auto-rig.
- Mixamo clips: idle, walk cycle; then on the phone, celebrate (rewards), pick up / unpack, wave.
- Camera SSX_CAM_v1 (-33 deg, long lens). The character turns in 45 deg steps for the 8 directions. Frames 800 x 1000, ankles on the template cross, transparent, no shadow.
- Two outputs from the same renders:
  1. **Pose-guide sheets**: flat gray figure, left and right limbs in two colors so they never swap. The reference for every player's sheets (manual now, AI input later).
  2. **The default mannequin's textured sheets**: every new player walks on day one; the glitch only shows for custom avatars without sheets.

## Per-player pipeline (manual, inside the 72 h)
1. Image-to-video with motion control (Kling-style, or Higgsfield motion transfer): the player's avatar + the guide render, one short loop per direction (8 clips).
2. Pull the frames from each clip and cut them out.
3. Upload on `/admin`; the importer fits the sheet once.
Test on Munzir's own avatar first.

## Later: 3D generation and rigging
Avatar image to a 3D model (Tripo, Hyper3D Rodin), auto-rig (Mixamo, or the generator's own rigging), animate with the same Mixamo clips, render from SSX_CAM_v1: any number of animations per avatar with no per-frame work, and possibly real-time 3D avatars instead of sprites. Waits until generated models are faithful enough to the player's face and outfit; until then sprites from the real photo look more like the player.

## Upgrade levels (Munzir, Dec 15)
`[ upgrade skin ]` in My Avatar (03d3). A skin's level is how many animations it has.
- **Level 0:** the front cutout (what the avatar maker makes).
- **Level 1:** a generated back view. Front and back, each mirrored, give 4 diagonal facings. Needs a back-view template from the reference rig.
- **Level 2 (optional):** 8 directions, adding side views. Also on the phone.
- **Higher:** idle and walk sheets (the 72 h premium request).
- **The default mannequin** ships with everything, as the full example.
