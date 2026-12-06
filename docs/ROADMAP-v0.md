# v0 roadmap (from the Dec 2 update)

Read `docs/PRODUCT.md` and `docs/AGENT.md` first. Sketches: `docs/vision/2026-12-02/`. One brief at a time, in this order. Old 02e (items) and 02f (bake) moved to `docs/briefs/_old/`; their ideas live on in 03f and 03h.

| # | Brief | What the player gets | Status |
| --- | --- | --- | --- |
| 01 to 02d | Foundation, auth, sounds, 3D room, avatar creator, walls and surfaces | Built | done |
| **03a** | Shell and navigation | New corner text, help and settings buttons, `mission center / memory / input history` nav, edit by 3 s hold, receipt as a 10 s overlay with count-ups, landscape rule. Old vault, insights, notes and patterns gone from the UI | done |
| **03b** | Agent v2 (inner layer) | Sorter routes to memory, missions, locator, accountant; hidden AI response per input; memory blocks; main quests, sub-missions, Today, daily warm-ups with tiers; location from text or GPS | done |
| **03c** | The three windows | Mission Center (check-offs, edit), Memory (view and edit blocks), Input History (input, reward, response, changes) | done |
| **03d** | Walking and animations | Tap a tile to move (glitch transition by default, smooth walk with a walk sheet), idle and walk sprite sheets, outlined clickable objects the avatar walks to, the premium animation request with a 72 h timer, an admin upload page. Munzir's legacy walk sheet imported as the first test | done |
| **03y** | Quick fixes | Wall corners, no browser overlay on long-press, an x on every panel, glitch move that travels, cutout outline instead of a box, sounds restored everywhere, game-feel for clickable objects | done |
| **03y2** | Movement tweaks | Faster walk, camera follows the avatar (portrait), straight-line walking with smoothed paths, tapping the avatar always wins | done |
| **03d2** | My Avatar | Avatar tap opens My Avatar: belt, new avatar, edit or outfit change, profile completion questions (+50), Enhance (where the walk request lives) and Skills & Stats placeholders. Live photo proof for avatars | done |
| **03f** | Objects | The object system that ties the layers together: one `ssx_objects` model used by rewards (boxes that open), missions (an object for a finished quest), memory (`possessions` become placeable objects), and clickable objects with functions (later the responder pet). A real-size box + an iso reference image; add from a floor tile, from an input photo (priced, confirmed) or as a reward; live photo proof for owned items; real items look like stickers, imagined ones slightly ghosted | built, not deployed |
| **03p** | Smoothness | No new features: targeted reloads and optimistic updates instead of a full reload after every action, no Scene re-render per walked tile, taps judged by distance with instant feedback, nothing freezes between frames, half-size WebP sprite sheets, a `?perf=1` overlay | next |
| **03e** | Edit mode v2 | Built around **grid and object select**: tap tiles (or drag to select many) to add an object; tap an object to move, scale, edit, remove. Wall tools appear only after `add wall` or selecting a wall; new wall height `infinite` (up to the top of the space). Changes are a draft: `save` applies, `discard` reverts; a `clear space` tool. Dynamic cutaway: walls in front of the avatar are cut in a band from just in front of the feet to the bottom of the screen, about 5x the avatar width, centred on it and moving with it. Spaces belt, grid on, free camera |  |
| **03x** | Housekeeping (after 03c and 03d) | Old portfolio links redirected, email sender check, a quiet location log (each input's place and date stored for the future map, no map yet), plus Munzir's checklist (Resend, testers, the honest check) |  |
| **03g** | New space from photos (stretch) | Photos of a real place: iso render, accuracy check, split into floor, walls and suggested movable, collidable objects, rebuilt as an editable space | |
| **03h** | The bake (stretch, last) | One tap turns the locked layout into a photoreal final image; Home shows the bake, edit mode shows the layout | |

**v0 is done when** a new player can go around the whole loop without help: sign in, make an avatar, input a few real things, see rewards, find the response in history, see memory fill in, get and complete missions, and edit their space.

**Later:** walking and pose sprite sheets and Enhance, the responder pet or crystal ball, extra spaces, visible calendar, Skills & Stats, shop, subscription and currencies, the map, multiplayer.
