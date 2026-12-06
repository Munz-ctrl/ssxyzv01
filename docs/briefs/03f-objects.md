# Brief 03f: objects

Read `docs/PRODUCT.md`, `docs/AGENT.md`, `docs/VISION-scene.md`, and the sketches `docs/vision/2026-12-02/06-edit-mode.jpg`, `15-nb-visual-sorter-example.jpg`, `docs/vision/goal-scene.png`. Builds on 03d (clickable objects walk-to) and 03y (glow, shadow, float, sounds). Objects are what tie the layers together: rewards, missions, memory and the space.

## 1. Data (migration; the tables exist from `ssx_v0_core`, extend them)
- `ssx_objects` (the library): add `real_size_m` (w, d, h), `ref_image_path` (the iso cutout), `glb_path` (nullable, optional preview), `source` (`preset | generated | upload`), `created_by`, `prompt`. Reuse a library object when a new request matches an existing name closely, so the same suitcase is never made twice.
- `ssx_room_objects` (placements and ownership): add `space` (`home` for now), `scale` (default 1), `state` (`boxed | placed | stored`), `reality` (`real | imagined`), `verified` (live photo proof), `mission_id`, `memory_id`, `clickable` (default true). Keep `tile_x, tile_y, rotation, source_dump_id`.

## 2. Tool: `makeObject({ userId, name?, prompt?, photoUrl?, live })`
1. Name and real size from the agent model (`{ name, real_size_m }`, e.g. a suitcase about 0.45 x 0.28 x 0.7 m).
2. Reference image with Nano Banana: the object alone, drawn from our camera (-33 deg, 45 deg, long lens), plain light background, soft even light; then the cutout model to a transparent PNG. If the player's photo is already clean, skip generation and only cut it out.
3. Library row, then a room row. Async as a job (`ssx_jobs`), like the avatar.

## 3. Rendering
- A camera-facing card of the cutout, sized to the real height, standing on its footprint centre; the 03y soft round shadow under it.
- **Real** objects (`reality = real`, from a photo of something the player has): a thin white sticker edge. **Imagined** ones (typed or rewarded): slightly ghosted (a touch lower opacity and saturation).
- Footprints block tiles for walking; the 03y2 smoothed path goes around them.

## 4. Four ways to get an object
1. **Reward box**: when a main quest completes, the missions agent names an object that marks it ("first job offer letter", "clio trophy"). A cardboard box drops on a free tile near the avatar (reuse the 02b box drop). Tap it: the avatar walks over, the box opens with a sound and the object appears (generated meanwhile; the box is the loading state). Linked by `mission_id`.
2. **From an input photo**: when the sorter routes `visual` for an owned thing ("just bought Air Max 12s" + photo), the receipt overlay offers `[ add to my space · N cubes ]`. Confirm: generated and placed as `real`; `verified` if the photo was taken live.
3. **From a floor tile**: tap an empty tile, `[ + add object ]`, a prompt or a photo, price shown, confirm.
4. **From memory**: entries in the `possessions` block get a `[ place ]` action that makes or reuses the object (linked by `memory_id`).
Prices from `config/cubes.json` (`costs.item`, placeholder until the economy session). Rewards are free.

## 5. Object panel
Tapping an object (03d walk-to, 03y float and glow) opens: name, where it came from (the input date or the quest), `real` or `imagined`, verified check if live. Actions: `move` (then tap a free tile), `rotate`, `store` (state `stored`, off the floor), `remove`. A `my stuff` list (stored objects with `[ place ]`) sits under the `possessions` block in Memory.

## Done when
- Completing a main quest drops a box; opening it reveals an object linked to that quest.
- "just bought air max 12s" + a live photo offers to add them; they appear as a verified real object with the sticker edge.
- An object added from a floor tile by prompt appears ghosted as imagined.
- The avatar walks around objects; move, rotate, store and place work; a matching second request reuses the library object.
- Log with screenshots; `npm run build` passes.
