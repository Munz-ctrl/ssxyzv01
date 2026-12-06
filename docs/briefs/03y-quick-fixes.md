# Brief 03y: quick fixes from Munzir's playtest (Dec 5)

Run after 03c and 03d. Small, visual and UX only.

## 1. Wall corners overlap
`src/scene/Walls.tsx` extends every wall run half a thickness past both ends "so corners close". Where two walls meet, both extensions overlap, so the corner shows doubled faces, flicker or a lump, worst on outer corners. Fix in geometry, not the camera:
- At a corner shared by two runs, extend only one of them (e.g. the run along x) by the full thickness and none on the other; at a free end, no extension. Or build each corner as one mitred joint. Pick the one with no seams in the grid shader (the 1 m lines must line up across the corner).
- Check: L corner, T junction, outer corner, the two backdrop walls, cutaway walls.

## 2. No browser selection or callout on long-press
Holding the room for edit mode shows the browser's select or magnifier overlay. Fix on the web now (no app wrap needed): on the app root and the 3D canvas set `user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: none` (canvas), and `preventDefault` on `contextmenu` and `selectstart` there. Text inputs and panels keep normal selection.

## 3. An x on every panel
Mission center, memory, input history, settings, help, the input panel and edit mode panels get a `[ x ]` in their top right that closes them at once. Swipe down on a portrait panel also closes it. Tapping the nav item again keeps working.

## 4. Glitch move travels, not teleports
The default (no walk sheet) move currently jumps. Keep the glitch look exactly as it is, but **travel the path at the walk speed** (`config/animation.json`), glitching the whole way: the avatar visibly moves tile to tile with the RGB-split and scanline jitter running continuously, then settles on arrival.

## 5. Avatar outline: a stroke on the cutout, not a box
The avatar now shows a rectangular outline (likely the selection or hover box on the sprite plane). Remove the box. When the avatar is selected or focused, draw an outline that follows the cutout itself: a thin stroke around the PNG's alpha edge (shader or a dilated alpha mask), soft white, gently pulsing. No outline when idle.

## 6. Sounds back everywhere
The 03a to 03d work lost sound effects. Restore every existing one (tap tick, cube count, bar fill, level up, thud, glitch) and add sounds to everything clickable since: nav items, panel `[ x ]`, check boxes in mission center (a satisfying check), memory edits, object taps, walk start and arrive, the hold-to-edit ring and trigger. One short, quiet sound each, all through `src/lib/sfx.ts`, and the mute toggle covers all of them.

## 7. Clickable objects feel like a game
- **Idle:** a slow glow pulse or a few subtle floating sparkles over clickable objects (pick one; animated, never a static outline). Remove the current static outline.
- **Shadow:** every object gets a soft round fake shadow on its tile, like the avatar's.
- **Select:** the object floats up smoothly (about 10 to 15 cm, ease out) while its panel is open and floats back down when it closes, with a sound on each.
- **Distance:** an object's panel closes automatically when the avatar walks more than about 2 tiles away from it.

## Done when
- No corner overlap anywhere; grid lines continuous across corners.
- Holding the room 3 s on an iPhone shows only our ring, no browser overlay.
- Every panel closes with one tap on `[ x ]`.
- The glitch move travels at walk speed; no rectangle around the avatar; every tap and action has its sound; objects glow or sparkle, cast a soft shadow, float on select and close their panel when the avatar walks away.
