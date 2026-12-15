# Brief 03x: housekeeping (after 03c and 03d)

Small fixes collected Dec 5. Code items first; then a checklist Munzir does outside the code.

## Code
1. **Old portfolio links.** Redirect `/apps/portfolio/*` to `/portfolio` in `vercel.json` (permanent), so old shared links keep working.
2. **Email sender check.** If `SMTP` / Resend is configured in Supabase, nothing to do. If not, the walk-request email from 03d falls back to the admin page only; log which one is active.

3. **Quiet location log (map backend, no map yet).** New `ssx_location_log`: `user_id, dump_id, lat, lng, city, source (text | gps), at`. The locator writes a row whenever it resolves a place. Memory entries and objects can point at a log row later, so iso memories tie to places and dates. A map viewer (Leaflet, like the legacy map) comes later.

4. **Factory reset and delete account** (Munzir, Dec 15). Both in Settings, each behind a typed confirmation (`reset`, `delete`).
   - **Factory reset:** wipes every game row for the player in the `ssx_` tables (inputs, memory, missions, checks, ledger and wallet, objects and placements, room layout, jobs, avatars, animations) and their storage files. The sign-in stays, and the app starts again as a brand new player.
   - **Delete account:** the factory reset, then the sign-in itself through the Supabase admin API. Check the foreign keys from legacy tables (`players.owner_id`, `dressup_*`) first, so the delete never fails on them; leave legacy rows alone.

## Munzir's checklist (not code)
- [ ] Custom email sender (Resend) in Supabase, so outside testers get their confirmation email. Then raise Authentication > Rate Limits.
- [ ] Pick 3 to 5 people to test once 03c and 03d are live.
- [ ] The honest check: after a week of use, "what did Sunsex give me that a Claude chat didn't?"

Not here on purpose: the farming guard and all pricing wait for the economy session (`docs/ECONOMY.md`). The real-vs-imagined look and boxes as the reward moment belong to 03f (items).
