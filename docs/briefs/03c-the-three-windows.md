# Brief 03c: the three windows

Read `docs/PRODUCT.md` ("Two layers", "Missions", "Memory"), `docs/AGENT.md`, and the sketches `docs/vision/2026-12-02/03-three-windows.jpg`, `11-nb-memory-missions-history.jpg`, `01-home-screen-update.jpg` (landscape panel). The data already exists from 03b; this brief gives it screens. No agent changes.

## Layout (all three)
- Portrait: each window is a full-height panel over the room, closed by tapping its nav item again (as in 03a). Landscape: mission center is the right panel by default; memory and input history replace it when chosen.
- Space Mono, the existing panel style, lowercase copy, no em dashes. Long lists scroll inside the panel.

## 1. Mission Center
Three sections, in this order:
- **main**: each main questline with its tier reward (`+200`) and its sub-missions indented under it, each with its own reward and a check box. Collapsed to 3 subs, `more` to expand. Notes attached by the agent (03b `notes`) show as small gray lines under the mission, newest first, max 3 then `more`.
- **today**: "today you could", up to 4 items with rewards and check boxes.
- **daily**: universal and custom warm-ups with a counter `2/5`, a check box each. Checked today = filled box, can't uncheck, resets at the player's local midnight.
- Checking anything calls `POST /api/mission/check` and plays the receipt overlay (03a). Finishing the last sub of a main shows both lines.
- **Edit**: long-press a mission (or an `edit` link per section) for `rename`, `move up / down`, `remove` (goes to a `done and removed` list at the bottom, not deleted). `+ add mission` at the end of main and daily lets the player add their own (the agent sizes main ones on the next input; player-added dailies pay the daily rate).
- Empty states: `nothing yet. say what you're working on.`

## 2. Memory
- Blocks in this order: about you, current situation, places, people, work, habits, possessions, other. Empty blocks are hidden. Each entry: title + body, small gray `from <date>` under it.
- Tap an entry to edit title or body inline; `remove` deletes it. Player-edited entries show a small dot and the agent never changes them (03b trigger).
- `+ add` at the end of each block for the player's own entry.
- Top line: `what sunsex knows about you. edit anything.`

## 3. Input History
- Newest first, grouped by day. Each input: the text (or a thumbnail for a photo), time, the cubes it earned or spent.
- Tap to expand: the **hidden AI response**, then what changed, read from `ssx_dumps.route.results`: memory edits (`+ places: williamsburg`), mission edits (`mission updated: find a place`), location (`location: philly`), the ledger lines.
- Spam inputs show `...` and nothing else.

## Done when
- Munzir sees his mains with subs, today, and the 5 dailies; checks a daily once (second tap does nothing), completes a sub and gets the overlay.
- He edits a memory entry, it shows the dot, and a later input does not overwrite it.
- Input History shows the Philly and Equinox inputs with their responses and changes.
- Portrait and landscape screenshots in `docs/LOG.md`; `npm run build` passes.
