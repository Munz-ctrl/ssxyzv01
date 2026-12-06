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

## Done when
- No corner overlap anywhere; grid lines continuous across corners.
- Holding the room 3 s on an iPhone shows only our ring, no browser overlay.
- Every panel closes with one tap on `[ x ]`.
