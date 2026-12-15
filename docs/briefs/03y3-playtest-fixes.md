# Brief 03y3: playtest fixes (Dec 15)

From Munzir's Dec 15 notes and nine days of real inputs. Run after 03p. How the missions agent tracks and lays out missions waits for an agent session (`docs/AGENT.md`, "Open for the agent session"). This brief only fixes bugs and changes how things are shown.

## 1. Cube icon
Replace the ice cube emoji with a small black square everywhere. One `Cube` component (an inline SVG square sized to the text; add a thin light edge wherever it sits on a dark background so it stays visible). About 19 places in `src/`, plus strings built in `api/` (`createAvatar`, `makeObject`, receipts): the server sends numbers, the client draws the icon. Done when `grep -r "🧊" src api config` finds nothing.

## 2. Real means live camera only
`api/objects.ts` marks any object made from a photo as `real`. Only a photo taken in the app through `[ take one now ]` counts as real (same live rule as 03d2: in-app capture, file time under 2 minutes). Library photos make `imagined` objects (the ghosted look). One-time fix for existing rows: a placement that is `real` but not `verified` becomes `imagined`.

## 3. One object system
- The 03d test box (`test_object` in `config/animation.json`) is hardcoded: it can't be moved and has no options. Move it out of config into the shared object library as a normal object, so it behaves like every other object.
- Every object, whatever its source (reward box, input photo, floor tile, memory, starter), goes through one path: tap, the avatar walks there, the same panel with the same options (move, rotate, store, remove; open for boxes).
- **Objects can have a function.** A `function` column on `ssx_objects` (`open:missions` now; `open:memory`, `open:history` and `responder` later). Tapping a function object walks there and opens its window; a small `[ ... ]` in that window gives the usual object options.
- **First function object: a mission board.** Every player gets one, placed on a free tile by default, free. Tapping it opens Mission Center. Make it once with `makeObject` into the shared library; Munzir can replace the image later.

## 3b. Starter objects belt (Munzir, Dec 15)
- Free default objects every player can place instantly, no generation and no cubes: **the test box** and **a floating glowy hue** (a soft coloured light orb that hovers and glows; pulses gently like the object glow from 03y). The mission board is in the belt too, for a player who stored theirs.
- When adding an object to a tile (the 03f add-object sheet), a row of small preview PNGs of these starter objects sits **above** the current contents (the words and photo options). Tap one and it is placed on that tile right away.
- Starter objects are shared library rows (`shared`, `source = 'starter'`), listed in `config/objects.json`, so more can be added without code.

## 3c. Stack surface: a hidden label on every object (Munzir, Dec 15)
- New column on `ssx_objects`: `surface` = `stable` or `top`. Never shown to the player.
  - **`stable`:** big objects with a clear, flat, steady top that other objects can sit on (a table, the test box, a car, a dumpster). Also store `top_m`, the height of that surface (usually `height_m`).
  - **`top`:** small or unsteady objects that are the highest point of a stack: nothing goes on them (a plate of food, a t-shirt, a trash bag, the floating hue, the mission board).
- `makeObject` decides it when it names and sizes the object (one more field in its answer, with a few examples in its prompt). Starter objects get it in config. Backfill the 3 existing objects.
- Only the label lands now. Placing objects on top of `stable` ones is built in 03e (edit mode v2).

## 4. Input box: questions that move, and the answer in the same place
- The suggested questions don't rotate. Rotation only runs while the field is not focused, and opening the panel focuses it (likely cause, confirm). Rotate whenever the field is empty, focused or not.
- After an input, the AI's short response shows in that same spot, in the same style, and stays until the next input or until the panel closes. The full response stays in Input History.
- The questions themselves stay the static list for now (the personal nudge agent is under "Later" in `docs/AGENT.md`).

## 5. Show less, keep everything
Rule: a panel shows what helps the player act. Everything else stays stored and readable in history or the dev trace.
- **Mission Center:** each mission shows its title, tier, progress and next step. Agent notes fold behind a small `notes (3)` tap and are never the main text.
- **Receipt:** at most one short line per change.

## 6. Dev trace (admins only)
Uses `ADMIN_USER_IDS`, like the 03d animation desk. In Input History, admins get a `trace` toggle on each input showing:
- the sorter's plan and its reason for each agent
- each agent that ran, its edits and its skipped edits (with why)
- the event and place found
- time per agent, model, and tokens or cost when available
Store the extra fields in the dump's `route` (no new table). At the top of the trace view: inputs today and failures today. Purpose: Munzir sees why the agent did what it did, so he can shape it.

## 7. Two agent bugs (no redesign)
- **Dates.** "In 6 weeks" said on 2026-12-06 was stored as 2026-01-17 by the calendar, while the mission note said 2027-01-17. Give every agent the full local date with the year, and validate: a future phrase can never produce a past date. Add a test.
- **No silent failures.** The Dec 9 input has an empty route and no response. Find why if the logs still have it. Then: when the sorter or an agent fails, retry once; if it still fails, the receipt says the input was saved but not read, and Input History shows `[ try again ]` on it. Never a blank.

## Done when
- No ice cube anywhere; the black square reads well on every background.
- A library photo makes a ghosted (imagined) object; only an in-app live photo makes a real one.
- Every object in the room, the test box included, can be tapped, moved and stored the same way; nothing is hardcoded in config any more.
- The add-object sheet shows the starter belt (test box, glowy hue, mission board) above its options; tapping one places it at once, free.
- Every object row has a `surface` (`stable` or `top`); a table-like generated object comes back `stable`, a plate or a t-shirt comes back `top`.
- A new and an existing player both have a mission board; tapping it opens Mission Center.
- Suggested questions rotate while the input is open and empty; after sending, the response sits in that spot until the next input or close.
- Mission Center shows no agent notes unless tapped.
- As admin, every input in history has a trace; as a normal player there is no trace.
- "In 6 weeks" resolves to the right year; a forced agent failure shows the saved-not-read note and a working `[ try again ]`.
