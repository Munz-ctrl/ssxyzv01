// Brief 03b: seeds ssx_memory from each player's old vault items (insights, notes, patterns) and
// dumps, with one memory agent call per player, and gives every player the universal warm-ups.
// Existing missions became kind = 'main' in the migration; this reports how many.
// Dumps flagged as risk are never sent. Players who already have memory are skipped (--force to run anyway).
// Server only: needs SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and ANTHROPIC_API_KEY.
//
//   npx tsx --env-file=.env.local scripts/migrate-memory.ts                 (dry run, every player)
//   npx tsx --env-file=.env.local scripts/migrate-memory.ts --user <email or id>
//   npx tsx --env-file=.env.local scripts/migrate-memory.ts --apply

import { localDay } from '../shared/receipt.js';
import { clean } from '../api/_lib/apply.js';
import { admin, must } from '../api/_lib/http.js';
import { applyMemory, loadMemory, planMemory, runMemoryAgent } from '../api/_lib/memory.js';
import { ensureDailies } from '../api/_lib/missions.js';
import { loadDailies } from '../api/_lib/rules.js';
import { pageAll, resolveUser } from './rescore.js';

const MAX_DUMPS = 120;
const MAX_CHARS = 40000;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

// Old material, oldest first, as one block for the memory agent.
export function bundle(vault: { kind: string; body: string; created_at: string }[], dumps: { raw_text: string | null; created_at: string }[]) {
  const lines = [
    'Old notes the app kept about the player (insights, notes, patterns):',
    ...vault.map((v) => `- [${v.created_at.slice(0, 10)}] (${v.kind}) ${clean(v.body, 400)}`),
    '',
    'Their inputs, oldest first:',
    ...dumps.map((d) => `- [${d.created_at.slice(0, 10)}] ${clean(d.raw_text, 600).replace(/\s+/g, ' ')}`),
  ];
  let out = '';
  for (const l of lines) {
    if (out.length + l.length > MAX_CHARS) break;
    out += `${l}\n`;
  }
  return out;
}

export async function migrateMemory(userId: string, o: { apply: boolean; force: boolean }, log = console.log) {
  const db = admin();
  const limits = loadDailies();

  const memory = await loadMemory(db, userId);
  const vault = await pageAll<{ kind: string; body: string; created_at: string }>(
    (a, b) => db.from('ssx_vault_items').select('kind, body, created_at').eq('user_id', userId).order('created_at').range(a, b),
    'vault',
  );
  const risky = new Set(
    (await pageAll<{ dump_id: string }>(
      (a, b) => db.from('ssx_dump_parts').select('dump_id').eq('user_id', userId).contains('signals', { risk: true }).order('id').range(a, b),
      'risk parts',
    )).map((p) => p.dump_id),
  );
  const dumps = (await pageAll<{ id: string; raw_text: string | null; created_at: string }>(
    (a, b) => db.from('ssx_dumps').select('id, raw_text, created_at').eq('user_id', userId).order('created_at').range(a, b),
    'dumps',
  )).filter((d) => d.raw_text && !risky.has(d.id));
  const missions = must(
    await db.from('ssx_missions').select('kind, universal, status').eq('user_id', userId),
    'missions',
  ) as { kind: string; universal: boolean; status: string }[];

  const recent = dumps.slice(-MAX_DUMPS);
  log(
    `${userId}: ${vault.length} vault items, ${dumps.length} dumps (${risky.size} risk left out, sending ${recent.length}), ` +
      `${memory.length} memory entries, ${missions.filter((m) => m.kind === 'main').length} mains, ` +
      `${missions.filter((m) => m.universal).length}/${limits.universal.length} warm-ups`,
  );

  let edits = 0;
  if (memory.length && !o.force) {
    log('  memory already seeded, skipped (use --force to run the agent anyway)');
  } else if (!vault.length && !recent.length) {
    log('  nothing to read');
  } else {
    const out = await runMemoryAgent({ today: localDay(new Date(), 0), rows: memory, text: bundle(vault, recent), tag: 'history' });
    const plan = planMemory(memory, out, recent.slice(-50).map((d) => d.id));
    edits = plan.done.length;
    for (const d of plan.done) log(`  ${d.op} [${d.block}] ${d.title}`);
    for (const s of plan.skipped) log(`  skipped: ${s}`);
    if (o.apply) await applyMemory(db, userId, plan);
  }

  const seeded = o.apply ? await ensureDailies(db, userId, limits) : limits.universal.length - missions.filter((m) => m.universal).length;
  log(`  ${o.apply ? 'wrote' : 'would write'} ${edits} memory edits, ${Math.max(0, seeded)} warm-ups\n`);
  return { edits, seeded };
}

async function main() {
  const args = process.argv.slice(2);
  for (const key of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ANTHROPIC_API_KEY']) {
    if (!process.env[key]) fail(`${key} is not set`);
  }
  const apply = args.includes('--apply');
  const force = args.includes('--force');
  const userArg = args.includes('--user') ? args[args.indexOf('--user') + 1] : null;

  const users = userArg
    ? [await resolveUser(userArg)]
    : (await pageAll<{ user_id: string }>((a, b) => admin().from('ssx_profiles').select('user_id').order('user_id').range(a, b), 'profiles')).map(
        (p) => p.user_id,
      );

  console.log(`${apply ? 'migrate' : 'dry run'}: ${users.length} players\n`);
  let edits = 0;
  let seeded = 0;
  let failed = 0;
  for (const id of users) {
    try {
      const r = await migrateMemory(id, { apply, force });
      edits += r.edits;
      seeded += Math.max(0, r.seeded);
    } catch (err) {
      failed += 1;
      console.log(`  failed: ${err instanceof Error ? err.message : 'unknown'}\n`);
    }
  }
  console.log(`${apply ? 'wrote' : 'would write'} ${edits} memory edits and ${seeded} warm-ups for ${users.length - failed} players${failed ? `, ${failed} failed` : ''}.`);
  if (!apply) console.log('nothing was written. run again with --apply.');
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/migrate-memory.ts')) {
  main().catch((err) => fail(err instanceof Error ? err.message : 'migrate failed'));
}
