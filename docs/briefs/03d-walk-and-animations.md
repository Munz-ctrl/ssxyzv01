# Brief 03d: walking and animations

Read `docs/ANIMATION.md` (new), `docs/PRODUCT.md` ("Home screen"), and `docs/vision/2026-12-02/04-home-functionality.jpg`, `10-nb-main-page.jpg`. The old iso game (repo `sunsex-isometric-masterplan-and-strategy`, `index.html`) has a working 8-direction walk; its logic is a reference, its sheets are in `assets-src/animations/munz-legacy/`.

## 1. Tap to move
- Outside edit mode, tapping a floor tile moves the avatar there. Path on the grid around walls and items (A* on tiles, 8 directions, no corner cutting through walls). Tapping a blocked tile goes to the nearest free tile next to it.
- **No walk sheet** (the default): a short **glitch transition**: the avatar flickers out with a few frames of RGB-split / scanline jitter (under 300 ms), reappears on the target tile and settles. One soft sound. No walking.
- **With a walk sheet**: the avatar walks the path at about 1.4 m per second, playing the walk row that matches the screen direction of each step, then plays idle facing the last direction.
- The camera stays as is (no auto-follow) unless the avatar would leave the screen; then it eases to keep the avatar in view.
- Tapping the avatar keeps its 02d behaviour (zoom in). Tapping during a walk retargets.

## 2. Outlined clickable objects
- Objects marked `clickable` (for now: the test box from 02b and any item with an action) get a soft outline or glow.
- Tapping one walks (or glitches) the avatar to the nearest free tile beside it, faces it, then opens it (for now: a small panel with its name and `coming soon`).

## 3. Animation system
- `ssx_animations` table: `id, user_id, avatar_id, kind` (`idle | walk | custom`), `name`, `sheet_path`, `cols, rows, fps`, `fit jsonb` (scale and offset from the importer), `status` (`requested | ready | refunded`), `price, due_at, created_at, ready_at`. Own-row select; writes via `/api` with the service role.
- The room renders the active avatar from its sheets when they exist: idle loops when still, walk while moving. Still PNG when there is no sheet. Same anchor, same 3D shadow.
- `config/animation.json`: fps, walk speed, glitch timing.

## 4. Premium request (manual pipeline)
- `POST /api/animation/request { kind: 'walk' }`: checks the price (`costs.walk_animation` in `cubes.json`, add it at 2000), holds the cubes, creates a `requested` row with `due_at = now + 72 h`, emails Munzir (reuse the Resend SMTP if set up, else log it and show it on the admin page).
- The button lives in My Avatar > Enhance (03d2). For this brief, add a temporary `walk animation` row in settings so it can be tested.
- A scheduled check (or a check on each load) refunds requests past `due_at` with no upload: ledger refund row, overlay line `walk request refunded`.

## 5. Admin page
- `/admin` route, visible only to user ids in an `ADMIN_USER_IDS` env var.
- Lists open requests (player, avatar thumbnail, time left). For each: upload an idle or walk sheet; the server checks size and grid, runs the one-time fit from `docs/ANIMATION.md` (ankle point and head height from the first `down` frame, one transform for the whole sheet), shows a preview of the avatar walking on a grid tile, then `publish` marks it `ready` and the player gets `your walk is ready` on their next overlay.
- Also: `upload for any avatar` (no request) so Munzir can test without paying himself.

## 6. First test
- Import `assets-src/animations/munz-legacy/walk.png` (8 x 8, frames 634 x 793) and `idle.png` (3 x 4) as Munzir's walk and idle, through the admin page.

## Done when
- With no sheet, tapping tiles glitches the avatar around the room, around walls, never through them.
- With the legacy sheets, Munzir's avatar walks smoothly in all 8 directions with feet planted on the tiles (no sliding, no floating), and idles facing the last direction.
- A walk request holds the cubes, shows 72 h, appears on `/admin`, and an upload there makes it go live; an expired request refunds.
- Tests for the pathfinder, the fit and the refund; `npm run build` passes. Log with a short screen recording or frame strip of the walk.
