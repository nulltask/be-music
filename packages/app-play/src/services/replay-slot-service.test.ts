import type { BeMusicReplay } from '@be-music/player-engine/replay';
import { describe, expect, test, vi } from 'vite-plus/test';
import { describeReplaySlotSave, ResultReplaySlots, type ResultReplaySave } from './replay-slot-service.ts';
import { createMemoryReplaySlotBackend, ReplaySlotStore, type ReplaySlotTarget } from './replay-slots.ts';

const CHART: ReplaySlotTarget = { kind: 'chart', id: 'bmfp0:aaaa' };

function replay(): BeMusicReplay {
  return {
    format: 'be-music-replay',
    version: 0,
    clock: { unit: 'us', origin: 'chart-zero' },
    createdAt: '2026-10-26T03:00:00.000Z',
    chart: {
      title: 'Fixture A',
      chartFingerprint: CHART.id,
      sourceFormat: 'bms',
      laneMode: '7 KEY SP',
      lnMode: 1,
      judgeRank: { percent: 75 },
      noteCount: 0,
      notes: [],
    },
    inputs: [],
    play: {
      inputSources: [{ id: 0, kind: 'key', device: 'keyboard', label: 'z' }],
      mode: 'manual',
      autoScratch: false,
      longNoteSemantics: 0,
      end: { reason: 'complete' },
      beatorajaRules: '0.9.0',
      gauge: 'GROOVE',
      judgeRuleset: 'lr2',
    },
  };
}

const SAVE: ResultReplaySave = {
  payload: { kind: 'chart', replay: replay() },
  score: { lamp: 'HARD', exScore: 120, maxCombo: 40, missCount: 2, noteCount: 100 },
  title: 'Fixture A',
  previous: { lamp: 'NORMAL', exScore: 100, maxCombo: 40, missCount: 3 },
};

function slots(save: ResultReplaySave | null = SAVE) {
  const store = new ReplaySlotStore({ backend: createMemoryReplaySlotBackend() });
  const report = vi.fn<(text: string) => void>();
  return { store, report, slots: new ResultReplaySlots({ store, target: CHART, save: save ?? undefined, report }) };
}

describe('ResultReplaySlots', () => {
  test('saves into a slot once per result, showing it as saved by this result', async () => {
    const { slots: result, store, report } = slots();
    const changed = vi.fn();
    result.subscribe(changed);
    expect(result.states()).toEqual(['none', 'none', 'none', 'none']);
    expect(await result.save(2)).toMatchObject({ saved: true });
    expect(await result.save(2)).toBeUndefined();
    expect(result.states()).toEqual(['none', 'none', 'saved', 'none']);
    expect(store.exists(CHART)).toEqual([false, false, true, false]);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith('Saved the replay to replay slot 3');
    // Another result of the same chart sees the slot holding a replay.
    const next = new ResultReplaySlots({ store, target: CHART, save: SAVE, report });
    expect(next.states()).toEqual(['none', 'none', 'exists', 'none']);
  });

  test('auto-saves into the slots whose rule the play meets against the record before it', async () => {
    const { slots: result, store, report } = slots();
    await result.autoSave(['clear-update', 'never', 'miss-count-update-or-equal', 'max-combo-update']);
    expect(result.states()).toEqual(['saved', 'none', 'saved', 'none']);
    expect(store.history(CHART)).toHaveLength(1);
    expect(report).toHaveBeenCalledWith('Auto-saved the replay to replay slot 1');
  });

  test('keeps one history replay when all rules are disabled and lets multiple slots select it', async () => {
    const { slots: result, store } = slots();
    await result.autoSave(['never', 'never', 'never', 'never']);
    expect(result.states()).toEqual(['none', 'none', 'none', 'none']);
    expect(store.history(CHART)).toHaveLength(1);
    await Promise.all([result.save(0), result.save(1)]);
    expect(store.history(CHART)).toHaveLength(1);
    const [saved] = store.history(CHART);
    expect(saved?.key).toEqual(expect.any(String));
    expect(
      store
        .slots(CHART)
        .slice(0, 2)
        .map((slot) => slot?.key),
    ).toEqual([saved!.key, saved!.key]);
    expect(result.states()).toEqual(['saved', 'saved', 'none', 'none']);
  });

  test('keeps a history-only run without applying slot rules', async () => {
    const { slots: result, store } = slots({ ...SAVE, historyOnly: true });
    await result.autoSave(['always', 'always', 'always', 'always']);
    expect(store.history(CHART)).toHaveLength(1);
    expect(result.states()).toEqual(['none', 'none', 'none', 'none']);
    expect(await result.save(0)).toBeUndefined();
  });

  test('saves nothing from a result that cannot be saved, and says so when asked by hand', async () => {
    const { slots: result, store, report } = slots(null);
    expect(result.saveable).toBe(false);
    await result.autoSave(['always', 'always', 'always', 'always']);
    expect(report).not.toHaveBeenCalled();
    expect(await result.save(0)).toBeUndefined();
    expect(report).toHaveBeenCalledWith('This play cannot be saved to a replay slot');
    expect(store.exists(CHART)).toEqual([false, false, false, false]);
  });
});

describe('describeReplaySlotSave', () => {
  test('names the slot, the replays removed for room and why a save failed', () => {
    const record = { key: 'k', slot: 0 } as never;
    expect(describeReplaySlotSave(0, { saved: true, record, evicted: [record, record] }, false)).toBe(
      'Saved the replay to replay slot 1 (removed 2 older replays to make room)',
    );
    expect(describeReplaySlotSave(1, { saved: false, reason: 'budget' }, false)).toContain('size limit');
    expect(describeReplaySlotSave(1, { saved: false, reason: 'storage' }, true)).toContain('storage is full');
  });
});
