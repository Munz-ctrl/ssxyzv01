# Brief 03p: smoothness (Dec 6 playtest)

The app feels slow and a little buggy on the phone. No new features in this brief: make what exists feel instant. Read `src/App.tsx`, `src/lib/data.ts`, `src/scene/Scene.tsx`, `src/scene/Player.tsx` and `src/scene/Walls.tsx` first.

Measure before and after. Add a small dev overlay behind `?perf=1`: frames per second, React renders of `Scene` per second, and the last `loadGame` time in ms. Put the before and after numbers in the log.

## 1. Stop reloading the whole game after every action (biggest win)
Today almost every action calls `refresh()`, which runs `loadGame` (about 11 Supabase queries, then a second round) and replaces the whole `game` object. App and Scene then re-render from the top. Callers include mission check, memory add and remove, mission edits, room edit failures, object actions and the job poll loops.
- **Optimistic first.** Change the screen the moment the player acts: tick the mission, add or remove the memory entry, move the object, start the cube count-up. Roll back with a short note if the server says no.
- **Targeted reloads.** Split `loadGame` into small loaders (wallet and level, missions, memory, history, room and objects, avatar and jobs). Each action reloads only the part it changed, using what its API response already returns where it can. `loadGame` stays for sign-in, app start and coming back to the tab.
- **Polls stay small.** A job poll checks only that job's row. It reloads the one affected part once, when the job finishes, never the whole game on every tick.
- **Keep references stable.** When a part reloads, unchanged pieces keep the same object, so React skips them.

## 2. Walking must not re-render the scene every tile
`walker.onTile = setPlayerTile` sets React state on every tile step. At 2.2 m/s that is several full Scene renders a second, each rebuilding wall runs, cutaways and the taken-tiles set, mid-walk.
- Keep the avatar's tile in a ref.
- Work out which walls are cut away inside the frame loop (or on tile change) and set state **only when that set of walls changes**.
- Do the 2-tile object panel auto-close check in the frame loop, not in an effect keyed on the tile.
- Walls: memoise the runs, heights and materials on what they actually depend on.
- Wrap `Scene` in `memo` and pass it stable props (memoised callbacks, no new objects or arrays each render). A panel opening, the HUD counting up or a memory edit should cause zero Scene renders. Check with the perf overlay.

## 3. Taps must never be dropped
Taps resolve on pointerup and only count under 450 ms and 8 px. Slow, deliberate thumb taps are ignored, which reads as input lag.
- A tap is judged by **distance only** (keep 8 px, scaled by dpr if needed). No time limit, except that a press long enough to start a hold becomes a hold.
- **Instant feedback on pointerdown:** highlight the tile, object or avatar under the finger right away. The action itself still fires on pointerup.
- Start the hold timer and pointer capture only when a hold can do something (edit mode, or the 3 s hold to enter it). A normal tap does no hold setup.
- First tap after the app opens must work (no warm-up tap for audio or textures).

## 4. Nothing freezes between taps
The canvas uses `frameloop="demand"`. Anything that animates (walk, idle sheet, outline pulse, object glow and float, box drop and open, camera follow and ease) must keep calling `invalidate()` for as long as it moves, and stop when it is still. Audit each one. In dev, log a warning if an animation's value changes on a frame that was not requested. Idle with nothing moving should draw 0 frames per second; the idle sheet is the exception and should run only at its own frame rate.

## 5. Light sprite sheets before any animations are uploaded
Full-size sheets are huge: a walk sheet at 6400 x 8000 is about 205 MB on the GPU, enough to hitch or crash a phone. Mipmaps are off, so a small on-screen avatar shimmers.
- When a sheet is uploaded (the 03d admin page, and the avatar idle sheet), also store a **half-size WebP** (400 x 500 frames; a walk sheet becomes 3200 x 4000). The client loads the half-size one. Keep the original for later.
- Never ask the GPU for a texture bigger than `gl.capabilities.maxTextureSize`; fall back to a smaller copy if needed.
- Try mipmaps on the half-size sheet with a little padding between frames. Keep them if the avatar stops shimmering at 1x and frames don't bleed; otherwise leave them off and say so.
- Load the walk sheet after the room is up, not before first paint. Until it arrives, walking uses the glitch move.
- Test with the legacy walk sheet (`assets-src/animations/munz-legacy/walk.png`).

## 6. Small checks
- Cap the pixel ratio at about 1.75 on phones if it helps frame rate with no visible loss. Compare screens.
- Sounds: the first sound must not lag. Create and resume the `AudioContext` on the first touch, and keep decoded buffers.
- Signed URLs: no image or sheet is fetched twice in a session (the 50 minute cache should cover it; confirm).

## Done when
- With `?perf=1`: a panel opening, a mission check, a memory edit or a HUD count-up causes 0 Scene renders; walking across the room causes renders only when the cutaway changes.
- A mission check shows the tick and the cubes at once, with no pause or flash. No action triggers a full `loadGame` except start, sign-in and coming back to the tab.
- Slow taps, quick taps and taps right after opening the app all work. Every tap shows feedback under the finger at once.
- Standing still draws nothing except the idle sheet's own frames. Nothing visibly freezes mid-animation.
- The legacy walk sheet loads as a half-size WebP, plays smoothly on a phone, and the avatar doesn't shimmer at 1x (or the log says why mipmaps stayed off).
- Before and after numbers are in the log.
