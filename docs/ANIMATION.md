# Avatar animations (idle, walk, custom)

Decided Dec 5. Walk and custom animations are part of v0 as a premium unlock. AI sprite generation comes later; until then Munzir builds sheets by hand and uploads them.

## Sheet format
- **Frame = the avatar file spec**: 800 x 1000 px, transparent, ground point (ankle center) at (400, 875), 620 px = 1.8 m above it. A frame drops into the room exactly like the still avatar.
- **Idle sheet**: 3 columns (frames) x 4 rows (directions `down, up, left, right`), 2400 x 4000 px.
- **Walk sheet**: 8 columns x 8 rows (`down, up, left, right, down-right, up-right, up-left, down-left`), 6400 x 8000 px.
- **Custom** (later poses like "on the phone"): N columns x 1 to 8 rows, same frame size; name, frame count and fps in its row.
- Row order matches the old iso game, so its sheets import as they are.
- Templates with the cross and the 1.8 m line in every cell: `docs/templates/idle_sheet_template.png`, `docs/templates/walk_sheet_template.png`.
- Directions are **screen** directions (down = toward the camera). The player's facing is picked from the screen angle of movement in 8 octants, like `facing8FromAngle` in the old game.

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
