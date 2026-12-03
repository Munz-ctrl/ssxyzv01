# Brief 03b: agent v2 (the inner layer)

Read `docs/AGENT.md` (rewritten Dec 3), `docs/PRODUCT.md`, and the sketches `docs/vision/2026-12-02/02-architecture-outer-inner.jpg`, `12-nb-input-agent-web.jpg`, `15-nb-visual-sorter-example.jpg`, `16-nb-ai-response-rules.jpg`. Backend first; the three windows that show this are 03c. Schema changes go in a migration file; Munzir (or Claude in chat) applies it.

## Why
The November agent judged each dump almost alone: it could only touch a mission when a dump was a "plan", it had no profile of the player, and its insights repeated the dump back. Example that failed: "loved Williamsburg" did not reach the open "find a place" mission. v2 gives the agent memory and real mission editing.

## 1. Data (migration)
- `ssx_memory`: `id, user_id, block` (`about | current_situation | places | people | work | habits | other`), `title`, `body`, `source_dump_ids uuid[]`, `edited_by_player bool`, `created_at, updated_at`. Own-row RLS for select and update (the player can edit); writes from the agent via the service role.
- `ssx_missions`: add `kind` (`main | sub | today | daily`), `parent_id` (sub-missions point to their main), `tier` (`tiny | small | medium | large | epic`), `universal bool` (built-in warm-ups), `due_date date null`, `sort int`, `notes jsonb` (facts attached to a mission, e.g. "Williamsburg: loved it, near the L"). Existing rows become `kind = 'main'`.
- `ssx_mission_checks`: `mission_id, user_id, day date`, unique `(mission_id, day)`: dailies can be checked once per day.
- `ssx_dumps`: add `response text` (the hidden AI response), `route jsonb` (what the sorter decided).
- `ssx_profiles`: add `location jsonb` (`{ lat, lng, city, source: 'text' | 'gps', at }`).

## 2. The flow (`/api/dump`)
1. Pre-check as today (spam, rapid fire). Spam: no agent call, no response, no reward.
2. **Sorter** (one call): signals as today, plus a routing plan: which agents to run and a one-line reason each; any place mentioned; any dated event. Also writes the **response**: one short line, second person, productive, neutral, blunt. Never echoes the input back; adds something (a next step, a sharp observation, a question worth sitting with).
3. In parallel, only the agents the plan names:
   - **Memory agent**: gets the current memory blocks + the dump; returns edits (add, update, merge, retire) per block. It keeps blocks short and current, merges duplicates, and never stores what `docs/AGENT.md` safety rules exclude.
   - **Missions agent**: gets memory + open missions (all kinds) + the dump; returns edits: create a main with sub-missions, add or reorder subs, attach a fact to a mission's `notes`, mark progress or done, add or retire a custom daily, refresh Today (max 4 items). Picks a tier for every new mission.
   - **Locator**: place name to `{ lat, lng, city }` (use a simple geocoder or the model's best guess with city only; no paid map API in this brief).
4. **Accountant** (code, not AI): cubes from signals (`config/cubes.json` as today), mission rewards from `mission_tiers`, `proof_bonus.gps_location` when the client sends GPS. Ledger rows as today.
5. Save everything; return the receipt (cubes, level change, mission lines). The response is stored, not returned to the overlay.
- Keep one model in `config/cubes.json` (`agent.model`); allow a per-agent override (`agent.models.memory`, etc.).
- Every agent's output is validated with zod; a failing agent is skipped and logged, the rest still apply.

## 3. Dailies
- Universal warm-ups in `config/dailies.json`: `get out of bed`, `brush teeth`, `drink water`, `take 3 deep breaths`, `make your bed`. Seeded for every player as `kind = 'daily', universal = true`.
- Custom dailies come from the missions agent (max 3 active).
- `POST /api/mission/check`: checks a daily for today (once), or completes a main/sub/today item. Pays from tiers or `daily_warmup.cubes`. Completing every sub of a main completes the main and pays its tier.

## 4. Location
- Client may send `gps: { lat, lng }` with a dump if the player allowed location (ask once, from settings or on first `[ pic ]`). GPS wins over text and earns the bonus.

## 5. Migrate the old data
`scripts/migrate-memory.ts`: read each player's old vault items (insights, notes, patterns) and dumps, run the memory agent once over them to seed `ssx_memory`, and set existing missions to `main`. Dry run first; log counts.

## Done when
- Munzir's Williamsburg-style dump ("checked out a room in Bushwick, liked it but it's far from the L") attaches a note to the find-a-place mission and updates `places` in memory, with no plan needed.
- The Shibuya example from `docs/AGENT.md` produces: cubes, a location, memory edits (current situation, possessions), and a stored response.
- Spam gets no response and no reward.
- Dailies check once per day; finishing all subs pays the main.
- Tests for the accountant and the check endpoint; `npm run build` passes. Log 5 real dumps (input, route, memory edits, mission edits, response, cubes) in `docs/LOG.md`.
