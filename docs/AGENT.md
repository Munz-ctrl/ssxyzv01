# The Sunsex agent fleet

Updated 2026-12-03 from Munzir's Dec 2 update. Replaces the November draft (kept in `docs/_old/`). `docs/PRODUCT.md` is the product spec; this file is how the inner layer behaves.

## Principles (unchanged)
- The player is talking to **themselves**. The `[ + ]` is a private journal, not a chat.
- The AI works out of sight and answers somewhere else (the receipt overlay, the windows, later a responder object), never as a chat reply.
- Neutral and blunt. No judging, no preaching, no cheerleading. Short.
- Rewards real-life and spiritually fulfilling acts as much as productive ones.
- Every real input changes something the player can find: cubes, memory, missions, the space.

## The flow

```
input (text / voice / photo / live photo)
  -> sorter agent ---- spam / nonsense -> no response, no reward
       |
       +-> memory & profile agent     (always)
       +-> missions agent             (when a goal, step or completion shows up)
       +-> locator                    (when a place is mentioned, or GPS is shared)
       +-> visual agent               (when the space, an item or the avatar should change)
       |      +-> iso avatar / iso pose / iso space / iso object generators
       +-> calendar (backend only)    (dated events past and future)
       +-> accountant                 (cubes in and out, from config/cubes.json)
  -> output builder: receipt overlay + hidden AI response + Input History entry
```

The **sorter** decides where each input goes and what will change. It does not write the outputs itself.

## Each agent

| Agent | Job | Output |
| --- | --- | --- |
| **Sorter** | Splits the input into parts, labels signals (real, new, specific, reflective, plan, heavy, risk), routes each part | Routing plan + signals |
| **Memory & profile** | Keeps a neat, current profile like Claude's memory. Adds, edits and merges facts into blocks: about you, current situation, places, people, work, habits, and more | Memory block edits |
| **Missions** | Creates, updates and completes main questlines, sub-missions, Today items and custom daily warm-ups. Uses memory and the player's goals. Picks a **size tier** for each reward | Mission edits + tiers |
| **Locator** | Turns "I'm in Shibuya" or GPS into a location (coords + city). GPS earns more | Location update |
| **Visual** | Turns a visual request or a relevant photo into a job for the right generator (avatar, pose, space, object), always with a price and a confirm step | Generation job |
| **Calendar** | Logs dated events and future plans. Hidden for now | Backend entries |
| **Accountant** | The only one that moves cubes. Reads `config/cubes.json`. The AI never writes a raw cube number | Ledger rows |
| **Response** | Writes the one short AI response for the input: productive, neutral, blunt, insightful | Stored, hidden |

## Example

> "I'm in Japan staying at Shibuya Inn and I just bought a new pair of Air Max 12s. I'm here at the hostel, look how much stuff I got." + a photo of the room

- Sorter: real, new, specific. Routes to memory, locator, visual, calendar, accountant.
- Accountant: +X cubes.
- Locator: Shibuya, Tokyo.
- Memory: current situation "traveling in Japan, staying at Shibuya Inn"; possessions "Air Max 12s".
- Calendar: stay logged with the date.
- Visual: offers (optional, priced) an iso render of the room as a new space, and iso renders of the new items to add to the current space. The live photo counts as proof the items are real.
- Response (hidden): one short line in Input History.

## Rewards

- Input value: same signal system as before (`config/cubes.json`), plus bonuses for proof where proof matters (live photo for owned items and avatars, GPS for location).
- Missions: the agent sizes each one (tiny / small / medium / large / epic); code maps tiers to cubes. Bigger and longer pays more. Daily warm-ups: once per day each.
- Profile completion answers: fixed reward each.
- Spam or nonsense: nothing.

## Safety (unchanged)
Heavy inputs get a careful, human response. Any sign of self-harm risk: drop the game, answer seriously, show crisis resources (988 in the US). Never stored as a game event.

## Open for the agent session (Munzir, Dec 15)
Not build notes yet. To shape together before a brief.
- **Notes everything, extracts little.** Asked for 80 job applications in 6 weeks, it rightly added a daily "apply to 2 jobs". Then each "applied to a job" became a note on the main mission instead of checking the daily or counting toward 80. The missions agent has a `done` tool but no way to count partial progress (1 of 2, 3 of 80), so a partial step can only become a note.
- **Note internally, show only what helps.** Keep everything the agent learns, but the player sees progress and the next step, not a log.
- **Numeric goals get a progress bar** (80 applications). Each check adds to it.
- **Questlines vs missions.** The agent doesn't yet tell a single mission from a questline broken into a series of missions.
- **No duplicates between dailies and "today you should".** If the same task is in both, checking one checks the other and pays both rewards, but counts once toward the shared goal.
- **The agent shapes the Mission Center.** Periodically it rearranges the layout to fit each goal: numeric goals as bars, deadlines as a reverse-engineered timeline from the end goal back to today, where the player is now, and what the player literally asks for.
- **Responses must be visible** (the input box shows them from 03y3) and the suggested questions should become personal (the nudge agent, below).
- **Notes go to the right mission.** A birthday note landed on the housing mission.
- **How Munzir shapes agents:** each agent gets a one-line job, a list of what it may change, the shape of what it returns, and a set of real example inputs with the result he expects. The examples double as tests. The 03y3 dev trace shows what each agent actually did.

## Later
- **Responder object**: the player sets a placed pet or crystal ball as the voice; it shows the response as in-game text bubbles.
- **Nudge agent** (Munzir, Dec 5): keeps the rotating questions in the empty input box personal. A healthy mix of: questions that fill memory gaps, questions that move an open mission toward done, questions that earn more cubes, plus global prompts, tool tips ("try a live photo of something you got") and suggested uses. Refreshes after each input or daily; replaces the static `config/nudges.json` list.
- **Agent does a mission step for cubes** (e.g. "write the Claude prompt").
