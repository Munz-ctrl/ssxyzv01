# Brief 03a: shell and navigation

Read `docs/PRODUCT.md` (updated Dec 3), `docs/ROADMAP-v0.md`, and the sketches `docs/vision/2026-12-02/01-home-screen-update.jpg`, `05-input-and-reaction.jpg`, `10-nb-main-page.jpg`. UI only: no agent changes (that is 03b), no new tables.

## 1. Corner text (top left)
Three lines, Space Mono, same size as now:
- `sunsex isometric v0.1 · all rights reserved`
- `user · <display name>` (from `ssx_profiles.display_name`, falling back to the email name)
- `location · <x, y> <city>`: read from `ssx_profiles.location` if the column exists (03b adds it); until then, or when unknown, leave the line empty. Do not show the old pseudo coordinates.

Under the text, two small square icon buttons: `?` (help) and a gear (settings). Both open a small panel that says `coming soon` for now.

## 2. Navigation (top right)
- Replace `home / vault / history` with `mission center / memory / input history`. Tapping the active one again closes the panel and returns to the room (no separate `home` link).
- For now each panel shows today's data in the closest form: mission center = current missions (the old vault mission list), memory = `memory is being built` placeholder, input history = the old history list. 03b and 03c replace the contents.
- Portrait under 400 px wide: the three links can collapse into a small menu icon that opens them as a list.
- Remove avatar creation from the vault. Keep `make my avatar` reachable from a temporary `avatar` row in the settings panel until 03d builds My Avatar.

## 3. Remove from the UI
- Insights, notes, patterns: gone from every panel and from the receipt. Keep the data in the database (03b migrates it into memory).
- The `[ edit ]` button: gone.

## 4. Edit mode by holding
- Press and hold anywhere on the 3D space for 3 seconds (not on HUD or panels) to enter the existing 02d edit mode.
- Feedback while holding: a thin ring or bar filling around the finger point; a short haptic/tap sound when it triggers. Lifting early cancels. Moving the finger more than ~10 px cancels (so pans still work).
- Exit stays the existing `done` / exit control.

## 5. Input panel and receipt overlay
- Input panel: remove the `dump anything` header and the receipt section inside it. Keep the text box, `[ mic ]`, add `[ pic ]` (camera or library; send the photo with the dump if the API already accepts it, otherwise keep the button visible but disabled with `soon`), and send.
- After sending, close the panel and show the **receipt overlay** on the home screen for about 10 s (tap to dismiss early):
  - cubes counting up from 0 to the earned amount (reuse `sfx.cube` per step), the level bar filling with `sfx.fill`, `sfx.levelUp` on a new level, the cube count bottom right counting up too.
  - one line per mission created, updated or done.
  - spam: just `...` with the thud, no overlay beyond that.
- No AI text on the overlay (the response is hidden; 03b stores it, 03c shows it in history).

## 6. Landscape
Never show the `[ + ]` button and the open input panel at the same time. The right side shows the mission center panel by default; `[ + ]` swaps it for the input panel; closing input brings mission center back.

## Done when
- Corner text, icons and the new nav match `01-home-screen-update.jpg` in portrait and landscape.
- Holding the room 3 s enters edit mode; short taps and pans do not.
- A dump closes the panel and plays the 10 s overlay with count-ups; no insights, notes or patterns anywhere.
- `npm run build` passes. Log in `docs/LOG.md` with portrait and landscape screenshots.
