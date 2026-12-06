# Brief 03d2: My Avatar

Read `docs/PRODUCT.md` ("My Avatar", "Real vs claimed"), `docs/ANIMATION.md`, and the sketches `docs/vision/2026-12-02/08-avatar-screen.jpg`, `13-nb-avatar-builder.jpg`, `07-avatar-enhance.jpg`. Builds on 02c (avatar maker) and 03d (animations).

## Opening it
Tap the avatar: the existing zoom (02d) plus the cutout outline (03y), then the **My Avatar** panel. Closing it eases the camera back. Avatar creation and the walk request leave settings (remove the temporary rows).

## Layout (portrait, top to bottom; landscape as a right panel)
1. `my avatar` title and `[ x ]`.
2. **Profile completion bar** with a percent (e.g. `49%`).
3. **Avatar belt**: thumbnails of the player's own avatars, then the preset avatars, then `[ + ]`. The active one is marked.
4. The zoomed avatar stays visible in the room behind the panel.
5. Buttons: `[ edit avatar ]` `[ enhance ]` `[ skills & stats ]`.

## Profile completion
- Questions in `config/profile_questions.json`, starting with: where do you live right now, what do you do, what are you working toward this year, who are the people closest to you, what does a good day look like, where are you from. Each has a target memory block (`places`, `work`, `about`, `people`, `habits`).
- New players see the panel open on this section until it is complete; later it sits under the bar.
- Answering saves the answer as a memory entry in its block (marked player-written, so the agent never overwrites it) and pays `profile_question` cubes from `config/cubes.json` **once per question** (ledger row, receipt overlay line). Editing an answer later pays nothing.
- The bar = answered questions / all questions.

## Avatar belt
- Tap a thumbnail to switch: **free** for any owned or preset avatar. The room swaps the sprite (and its animations, if that avatar has sheets).
- `[ + ]` **new avatar**: opens the 02c maker and creates a separate avatar (never overwrites one). Price from `costs.avatar_change`; the first is free.
- **Live photo proof**: the maker offers `take a photo now` (camera capture) or `choose from library`. An avatar made from a photo taken in the moment is marked `verified` (small check on its thumbnail); library photos work but stay unverified.

## Edit avatar (outfit change)
- On the active avatar: a photo of an outfit or a few words ("black puffer, grey cargos").
- Same pipeline as 02c, but the template is the **player's current avatar** instead of the mannequin, and the prompt keeps the person, face, build and pose and changes only the clothes. Then cutout and normalize as usual.
- Saved as a new avatar in the belt (the old one stays). Price `costs.avatar_change`.

## Enhance
- A panel listing animations: `walk` (the 03d premium request: price, `ready within 72 h`, status if requested, `ready` when live), then `on the phone`, `custom pose` as `coming soon`.
- Shows which animations the active avatar already has.

## Skills & stats
A placeholder panel: `coming soon`.

## Done when
- Tapping the avatar opens My Avatar with the bar, the belt and the three buttons; `[ x ]` closes it and the camera eases back.
- Answering a profile question pays once, fills the bar and shows up in Memory with the player-edit dot.
- Switching between owned and preset avatars is instant and free.
- A new avatar from a live photo shows as verified; an outfit change creates a new belt entry from the current avatar.
- The walk request now lives under Enhance.
- `npm run build` passes; log with screenshots.
