# Sunsex v0: product spec

Updated 2026-12-03 from Munzir's Dec 2 update (sketches in `docs/vision/2026-12-02/`). Replaces the November spec (kept in `docs/_old/`). The living Build Bible is https://claude.ai/artifact/Mf7Y1XERjsNNYyEQkh7FL9; if they differ, the newest of the two wins and the other gets fixed.

## The idea

Sunsex shows your life from the observer's seat: the -33 degree isometric camera. You talk to yourself through the `[ + ]`; the app turns what you say into rewards, missions, a memory of who you are, and changes to your iso space. It is still "me talking to me": the AI works mostly out of sight.

## Two layers

**Outer shell (what the player plays):** the isometric space and avatar, missions, score and rewards.

**Inner layer (under the hood):** an agent fleet, the memory and user profile, and a backend organizer that builds each response and output. See `docs/AGENT.md`.

The inner layer reaches the player through three windows, which replace the old vault, notes, insights and history:

| Window | What it is |
| --- | --- |
| **Mission Center** | Main questlines broken into sub-missions, a "Today" list, and daily warm-ups. Rewards on every item. The player can view and edit missions. |
| **Memory** | Like Claude's memory: what the app knows about you, organized into blocks (about you, current situation, places, people, and more). Viewable and editable. |
| **Input History** | Every input with its reward or spend, the short AI response, and what it changed. |

**Insights, notes and patterns are gone** as player-facing things. What they were for now lives in Memory, the AI response and the Mission Center.

## The v0 core loop

v0 is one complete loop. Anything outside it waits for a later version.

1. **Sign in** (email + password) into your home space with the placeholder avatar.
2. **Home**: tap a tile and the avatar moves there with the glitch transition. Tap an outlined object and the avatar goes to it first. Tap the avatar to zoom in and open **My Avatar**.
3. **My Avatar**: create an avatar (live photo verified), the avatar belt (default and older avatars, `+` for a new separate avatar), edit or change outfit, and **profile completion** questions that reward cubes (+50 each).
4. **Input** `[ + ]`: text, voice, photo or live photo. The sorter decides where it goes. Every real input gives: cubes, one hidden AI response, a memory update. It may also: create or update missions, update location, start a visual change.
5. **Receipt overlay** on the home screen for about 10 seconds: cubes and level progress counting up, plus any missions created or updated. Visual change requests show the cost and ask to confirm first.
6. **Mission Center**, **Memory**, **Input History** (above).
7. **Edit mode**: hold the 3D space for 3 seconds. Select tiles, walls, items, the avatar; add and remove walls; textures from a photo or prompt; add an item; trash. Free camera with zoom.
8. **Stretch, end of v0**: a new space built from photos (reconstruction), then **the bake** (photoreal final image of the locked layout).

## Home screen

- **Corner text (top left, dynamic):** `sunsex isometric v0.1 · all rights reserved` / `user · <account name>` / `location · <coords> <city>` (left empty when unknown). Under it, two small icon buttons: `?` help and settings (placeholders for now).
- **Navigation (top right):** `mission center` / `memory` / `input history`. On small screens these can sit behind a menu icon.
- **Bottom:** level bar left, cube count right, `[ + ]` low center.
- **No edit button**: edit mode is the 3 second hold.
- **Landscape:** never show the `[ + ]` button and the open input panel at the same time. The right side shows the Mission Center; `[ + ]` opens input in its place.
- **Movement:** the free default between tiles is a short glitch transition (not a walk). **Walk and custom animations are in v0 as a premium unlock** (a big cube spend or the paywall). Until AI sprite generation exists, a purchase opens a request with a **72 hour timer** and Munzir makes the sheet by hand from the templates in `docs/templates/`, then uploads it. Spec: `docs/ANIMATION.md`.
- **Clickable objects** are outlined or glow; tapping one walks the player to it, then opens it.
- **Camera:** angle locked (45 / -33). Zoom and pan ease, never snap. Tapping the avatar eases in on it.

## Input and reaction

- Input panel: a text box, `[ mic ]`, `[ pic ]` (camera or library), send. No "dump anything" header. No receipt inside the panel.
- **Scenario A, rewards:** front: the receipt overlay (cubes, level, missions). Hidden: the AI response, the memory update, mission changes.
- **Scenario B, visual change request:** front: cost and confirm. Hidden: the request goes to the right generation workflow.
- **Nonsense or spam:** no response and no reward (a dull thud, `...`).
- **Heavy and risk:** heavy personal inputs still get handled with care in the response. If an input suggests risk of self-harm, drop the game: answer seriously and show crisis resources (988 in the US). This rule never changes.

## The AI response

- One short response for every real input: productive, neutral, blunt, insightful. Never cheerleading, never preaching.
- **Hidden by default.** It lives in Input History.
- **Later:** a dynamic asset you place (a pet, a crystal ball) can be set as the responder and speaks responses as in-game text bubbles after an input.

## Missions

| Kind | What | Who writes it | Reward |
| --- | --- | --- | --- |
| **Main questline** | A big goal ("find a job", "find a place"), with sub-missions ("apply to x/80 jobs", "apply to 1 job today") | Mission agent from memory and what the player wants | Sized by the mission agent: bigger and longer pays more. Sub-missions pay their own smaller amounts |
| **Today** | "Today you could…": a few steps toward the main quests | Mission agent | Small to medium |
| **Daily warm-ups** | Universal ones ("get out of bed", "brush teeth", "drink water") plus custom ones that push the big goals ("apply to 2 jobs") | Universal list + mission agent | Small. **Each can be checked once per day** |

The player can edit, reorder and remove missions. **The agent picks a size tier; code turns tiers into cubes from `config/cubes.json`.** The AI never writes a raw cube number.

## Memory

The memory agent keeps an up to date, neat profile of the player, like Claude's memory, built from every input. Blocks: **about you**, **current situation**, **places**, **people** (acquaintances, e.g. "November": a friend whose apartment you were in), **work**, **habits**, and more as needed. The player sees and edits every block. The calendar (past log and future plans) is organized in the backend and hidden for now.

## My Avatar

- Opened by tapping the avatar. Avatar creation is no longer in the vault.
- Avatar belt, `+` new avatar (separate), edit or change outfit, Enhance (later), Skills & Stats (later).
- **Profile completion bar** for new players: answering questions about yourself ("where do you live?", "what do you do?") rewards cubes and fills Memory.

## Real vs claimed

Proof earns more **only when proof matters**:
- **New avatar**: a live photo proves it is really you.
- **Acquired assets**: a live photo of something you got (the new Air Max 12s) proves you have it.
- **Location**: live GPS earns more than typing "I'm here".
- Cosmetic things (poses, textures, decorative items) get no live-photo advantage.

## Spaces

- Each player has a **home** space the app opens to. More spaces later (the edit mode spaces belt).
- New space price (later, placeholder): from a live photo 100 cubes, from an upload 1000.

## Visual rules

| Rule | Spec |
| --- | --- |
| Camera | -33 deg tilt, 45 deg rotation, orthographic stand-in for the long lens. All numbers in `config/camera.json` |
| Scale | 1 tile = 1 m. Portrait: 205 px per m at 1080 wide. Landscape: 116 px per m at 1920 wide |
| Default room | Two tall backdrop walls filling the screen above the floor, both with the white 1 m grid in their own plane; floor `#b3b3b3` with the white grid at 0.7 |
| Avatar files | 800 x 1000 transparent PNG, ground point (ankle center) at (400, 875), 620 px = 1.8 m above it. Template: `public/avatars/avatar_template.png`. Shadows drawn in 3D, not baked |
| Font | Space Mono |
| Copy | lowercase UI, no em dashes |

## Later (not v0)

Walking and pose sprite sheets and the Enhance panel; the responder pet or crystal ball; extra spaces; the visible calendar; Skills & Stats; shop, subscription and currencies (separate discussion: cube level, cubes, bucks, space); the map; multiplayer.
