# Brief 03y2: movement tweaks (Dec 5 playtest)

Small. Read `src/scene/Player.tsx`, `config/animation.json`, and the old iso game's movement (`facing8FromAngle` in `sunsex-isometric-masterplan-and-strategy/index.html`) for the feel we want.

## 1. Faster walk
Raise `speed_m_per_s` to about 2.2 (tune by feel; keep it in config). The walk sheet's playback speeds up with it so feet don't slide.

## 2. Camera follows the avatar
- **Portrait (default):** the camera follows the avatar smoothly (eased, slight lag, a small dead zone around the centre so tiny moves don't shake it).
- **Landscape:** follow only when the avatar gets near the screen edge (the whole room usually fits).
- Zoom, pan and the avatar-tap focus from 02d keep working; a manual pan pauses follow until the next walk.

## 3. Straight lines, not grid steps
- Walk in a **straight line from A to B** at any angle. The facing row is the closest of the 8 screen directions to that line (like the old game's `facing8FromAngle`); it only changes when the direction changes.
- When something blocks the straight line, keep the A* path but **smooth it**: drop every waypoint that has a clear line of sight to a later one, so the avatar walks a few straight legs around corners instead of tile-by-tile zigzags.
- Same for the glitch move.

## 4. Tapping the avatar wins
A tap on the avatar currently hits the floor behind it and starts a walk. Test the avatar first: a tap inside the avatar's visible cutout (alpha above a threshold, or its sprite bounds with a small margin) always selects the avatar; only taps outside it reach the floor and objects.

## 5. Panels and buttons win over the floor
Taps on panels, buttons and the HUD currently fall through to the room and start a walk, which makes panels hard to use. Fix the order: **UI first, then the avatar, then objects, then the floor.**
- Every panel, button, the nav, `[ + ]`, the overlay and the level bar stop the pointer event from reaching the 3D canvas (`stopPropagation` on pointerdown/up, or the canvas listens only to its own element, never `window` or `document`).
- A tap that starts on a panel never moves the avatar, even if the finger drifts onto the room before lifting.
- Scrolling inside a panel never pans the camera.

## Done when
- Walks feel brisk, in straight lines, with the right facing; corners take a few clean legs.
- In portrait the camera keeps the avatar in view while walking; landscape only moves near the edges.
- Tapping the avatar opens My Avatar every time, never starts a walk.
- Every panel button works on the first tap; nothing on a panel ever moves the avatar or the camera.
