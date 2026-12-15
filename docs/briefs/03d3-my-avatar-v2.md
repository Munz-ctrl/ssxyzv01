# Brief 03d3: My Avatar v2 (Dec 15)

Reworks the 03d2 panel. Read the 03d2 log entry and `docs/ANIMATION.md` ("Upgrade levels") first.

## 1. Profile questions move to Memory
The profile questions leave My Avatar and sit at the top of the Memory window, still paying `profile_question` (50) once each. Once all are answered, the progress bar disappears; the answers stay editable as memory entries.

## 2. Layout
- **Floating banner:** only the name and level (the "my avatar" title goes). It sits under the avatar, behind the sprite like a plinth or backdrop, so it never covers the avatar.
- **Bottom block, top to bottom:** the skin belt, then `[ new avatar ]` (was "edit avatar") and `[ upgrade skin ]` (was "enhance"). The skills & stats placeholder goes for now.
- **Upgrade level on every skin:** each preview in the belt shows its level, from how many animations that skin has.
- `[ x ]`, a swipe down or tapping the avatar again still close it.

## 3. Camera
- Portrait: the avatar sits in the middle of the screen or a little above, always clear of the bottom block. Landscape keeps the 03d2 rule (left of the panel).
- **Zoom curve:** about 90% of the zoom happens in roughly 1 s (fast ease out), then the last 10% creeps in over 7 to 10 s, barely noticeable. Closing uses the same shape: fast, then a soft settle. Numbers live in `config/camera.json`.

## 4. Upgrade skin, level 1: a back view, 4 directions
- `[ upgrade skin ]` lists the levels. Level 1 costs cubes (a placeholder in `config/cubes.json` until the economy session).
- Level 1 generates the back view of the skin from its front cutout, with the same template-swap pipeline as the avatar maker and a back-view template.
- Front and back, each mirrored, give 4 diagonal facings. Walking and standing pick the nearest of the 4.
- Level 2 (8 directions, adds side views) shows as locked for now. The premium walk request from 03d moves under upgrade skin as a later level.
- Same flow on the phone.
- **Needs** the back-view template from Munzir's reference rig. If it isn't in the repo yet, build the whole flow and keep level 1 off behind a config flag.

## 5. The default skin
The default mannequin will come with every animation (Munzir provides the sheets). Make sure a skin can load from repo files as well as from storage, and that it counts as the top level. Nothing else to build until the files arrive.

## Done when
- My Avatar shows only name and level above the bottom block; questions live in Memory, and the bar is gone once they're answered.
- The avatar is never covered by the banner or the bottom block, in portrait or landscape.
- The zoom does most of its move in a second and then settles slowly; closing feels the same in reverse.
- Each skin in the belt shows its level.
- With the template present, level 1 makes a back view, and the avatar faces 4 ways; without it, the button is off and nothing breaks.
