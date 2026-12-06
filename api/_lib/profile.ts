import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReceiptLine } from '../../shared/receipt.js';
import { must } from './http.js';

// Profile completion (brief 03d2). Each answer is a player-written memory entry in its block
// (the agent never overwrites those) and pays `profile_question` once per question, ever: the
// ledger row `profile_q:<id>` is the proof, guarded by a unique index. Editing an answer pays nothing.

export interface ProfileQuestion {
  id: string;
  question: string;
  title: string;
  block: string;
}

export const profileReason = (id: string) => `profile_q:${id}`;
export const PROFILE_PREFIX = 'profile_q:';

let questions: ProfileQuestion[] | null = null;
export function profileQuestions(): ProfileQuestion[] {
  questions ??= JSON.parse(readFileSync(join(process.cwd(), 'config', 'profile_questions.json'), 'utf8')).questions;
  return questions!;
}

export interface ProfileStore {
  answers(): Promise<Record<string, string>>; // question id -> memory entry id
  saveAnswers(map: Record<string, string>): Promise<void>;
  memoryExists(id: string): Promise<boolean>;
  addMemory(block: string, title: string, body: string): Promise<string>;
  updateMemory(id: string, body: string): Promise<void>;
  paid(reason: string): Promise<boolean>;
  pay(reason: string, cubes: number): Promise<boolean>; // false when it was already paid
}

export class ProfileError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const clean = (s: unknown, max: number) =>
  typeof s === 'string' ? s.replace(/\s*[—–]\s*/g, ', ').replace(/\s+/g, ' ').trim().slice(0, max) : '';

export async function answerProfile(
  store: ProfileStore,
  questionId: unknown,
  text: unknown,
  cubes: number,
  list = profileQuestions(),
): Promise<{ paid: number; memoryId: string; receipt: ReceiptLine[] }> {
  const q = list.find((x) => x.id === questionId);
  if (!q) throw new ProfileError('no such question', 404);
  const answer = clean(text, 400);
  if (!answer) throw new ProfileError('write an answer first');

  const map = await store.answers();
  let memoryId = map[q.id];
  if (memoryId && (await store.memoryExists(memoryId))) await store.updateMemory(memoryId, answer);
  else {
    memoryId = await store.addMemory(q.block, q.title, answer);
    await store.saveAnswers({ ...map, [q.id]: memoryId });
  }

  const reason = profileReason(q.id);
  const paid = !(await store.paid(reason)) && (await store.pay(reason, cubes)) ? cubes : 0;
  const receipt: ReceiptLine[] = [{ kind: 'head', text: '[ receipt ]' }, { kind: 'line', text: `profile: ${q.title}` }];
  if (paid) receipt.push({ kind: 'cubes', text: `+${paid} cubes`, cubes: paid });
  else receipt.push({ kind: 'note', text: 'answer saved' });
  return { paid, memoryId, receipt };
}

export function supabaseProfileStore(db: SupabaseClient, userId: string, rulesVersion: string): ProfileStore {
  const onboarding = async () =>
    ((must(await db.from('ssx_profiles').select('onboarding').eq('user_id', userId).maybeSingle(), 'profile') as { onboarding: Record<string, unknown> | null } | null)
      ?.onboarding ?? {}) as Record<string, unknown>;
  return {
    answers: async () => ((await onboarding()).profile_answers ?? {}) as Record<string, string>,
    saveAnswers: async (map) => {
      const current = await onboarding();
      must(await db.from('ssx_profiles').update({ onboarding: { ...current, profile_answers: map } }).eq('user_id', userId), 'save answers');
    },
    memoryExists: async (id) => !!must(await db.from('ssx_memory').select('id').eq('id', id).eq('user_id', userId).maybeSingle(), 'memory'),
    addMemory: async (block, title, body) =>
      (must(
        await db.from('ssx_memory').insert({ user_id: userId, block, title, body, edited_by_player: true }).select('id').single(),
        'add memory',
      ) as { id: string }).id,
    updateMemory: async (id, body) => {
      must(await db.from('ssx_memory').update({ body, edited_by_player: true }).eq('id', id).eq('user_id', userId), 'update memory');
    },
    paid: async (reason) =>
      ((must(await db.from('ssx_ledger').select('id').eq('user_id', userId).eq('reason', reason).limit(1), 'ledger') as unknown[]) ?? []).length > 0,
    pay: async (reason, cubes) => {
      const { error } = await db.from('ssx_ledger').insert({ user_id: userId, delta: cubes, reason, rules_version: rulesVersion });
      if (error?.code === '23505') return false; // the unique index: paid by a call a moment ago
      if (error) throw new Error(`pay profile: ${error.message}`);
      return true;
    },
  };
}
