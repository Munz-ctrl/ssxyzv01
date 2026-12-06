import { describe, expect, it } from 'vitest';
import { lifetimeEarned } from '../../shared/level.js';
import { answerProfile, profileQuestions, profileReason, type ProfileStore } from './profile.js';

function memoryStore() {
  const memory = new Map<string, { block: string; title: string; body: string }>();
  const ledger: { reason: string; delta: number }[] = [];
  let answers: Record<string, string> = {};
  let n = 0;
  const store: ProfileStore = {
    answers: async () => answers,
    saveAnswers: async (m) => void (answers = m),
    memoryExists: async (id) => memory.has(id),
    addMemory: async (block, title, body) => {
      const id = `m${++n}`;
      memory.set(id, { block, title, body });
      return id;
    },
    updateMemory: async (id, body) => void Object.assign(memory.get(id)!, { body }),
    paid: async (reason) => ledger.some((l) => l.reason === reason),
    pay: async (reason, cubes) => (ledger.some((l) => l.reason === reason) ? false : (ledger.push({ reason, delta: cubes }), true)),
  };
  return { store, memory, ledger };
}

describe('profile completion (03d2)', () => {
  it('has the questions from the brief, each with a memory block', () => {
    const qs = profileQuestions();
    expect(qs.map((q) => q.id)).toEqual(['lives', 'work', 'goal', 'people', 'good_day', 'from']);
    expect(new Set(qs.map((q) => q.block))).toEqual(new Set(['places', 'work', 'about', 'people', 'habits']));
  });

  it('saves the answer as a memory entry in its block and pays once', async () => {
    const { store, memory, ledger } = memoryStore();
    const first = await answerProfile(store, 'lives', '  philly,  fishtown ', 50);
    expect(first.paid).toBe(50);
    expect(memory.get(first.memoryId)).toEqual({ block: 'places', title: 'where i live', body: 'philly, fishtown' });
    expect(first.receipt.map((l) => l.text)).toEqual(['[ receipt ]', 'profile: where i live', '+50 cubes']);

    // editing later updates the same entry and pays nothing
    const again = await answerProfile(store, 'lives', 'brooklyn', 50);
    expect(again.paid).toBe(0);
    expect(again.memoryId).toBe(first.memoryId);
    expect(memory.get(first.memoryId)!.body).toBe('brooklyn');
    expect(ledger).toEqual([{ reason: profileReason('lives'), delta: 50 }]);
  });

  it('never pays twice, even if the player deleted the entry', async () => {
    const { store, memory, ledger } = memoryStore();
    const a = await answerProfile(store, 'work', 'designer', 50);
    memory.delete(a.memoryId);
    const b = await answerProfile(store, 'work', 'designer and dj', 50);
    expect(b.memoryId).not.toBe(a.memoryId);
    expect(b.paid).toBe(0);
    expect(ledger).toHaveLength(1);
  });

  it('refuses an unknown question or an empty answer', async () => {
    const { store } = memoryStore();
    await expect(answerProfile(store, 'nope', 'x', 50)).rejects.toMatchObject({ status: 404 });
    await expect(answerProfile(store, 'work', '   ', 50)).rejects.toThrow('answer');
  });

  it('profile cubes count as earned (level), like any reward', () => {
    expect(lifetimeEarned([{ delta: 50, reason: profileReason('work') }])).toBe(50);
  });
});
