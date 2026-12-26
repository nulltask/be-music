import { describe, expect, test } from 'vite-plus/test';
import { createPlayerStateSignals } from './state-signals.ts';

describe('player state signals', () => {
  test('publishes judge/combo updates with tick increments', () => {
    const signals = createPlayerStateSignals(1);
    expect(signals.judgeComboTick()).toBe(0);

    signals.publishJudgeCombo('GREAT', 12, '11', 123);
    expect(signals.judgeComboTick()).toBe(1);
    expect(signals.getJudgeCombo()).toEqual({
      judge: 'GREAT',
      combo: 12,
      channel: '11',
      updatedAtMs: 123,
    });
  });

  test('says of a POOR what it stands for, until the next publish', () => {
    const signals = createPlayerStateSignals(1);
    signals.publishJudgeCombo('POOR', 4, '21', 100, undefined, 'empty', -300);
    expect(signals.getJudgeCombo()).toMatchObject({ poor: 'empty', emptyPoorDeltaMs: -300 });
    expect(signals.getJudgeCombo().deltaMs).toBeUndefined();
    signals.publishJudgeCombo('POOR', 0, '21', 200, 300);
    expect(signals.getJudgeCombo().poor).toBeUndefined();
    expect(signals.getJudgeCombo().emptyPoorDeltaMs).toBeUndefined();
    expect(signals.drainPendingJudgeCombos()).toEqual([
      { judge: 'POOR', combo: 4, channel: '21', poor: 'empty', emptyPoorDeltaMs: -300, updatedAtMs: 100 },
      { judge: 'POOR', combo: 0, channel: '21', deltaMs: 300, updatedAtMs: 200 },
    ]);
  });

  test('normalizes combo and deduplicates paused/high-speed writes', () => {
    const signals = createPlayerStateSignals(2);
    signals.publishJudgeCombo('BAD', -4, '12', 100);
    expect(signals.getJudgeCombo().combo).toBe(0);

    signals.setPaused(false);
    expect(signals.paused()).toBe(false);
    signals.setPaused(true);
    expect(signals.paused()).toBe(true);

    signals.setHighSpeed(2);
    expect(signals.highSpeed()).toBe(2);
    signals.setHighSpeed(2.5);
    expect(signals.highSpeed()).toBe(2.5);
  });

  test('drainPendingJudgeCombos returns every publish in order, then clears', () => {
    // Regression cover for the AUTO PLAY simultaneous-press bomb bug: when several `publishJudgeCombo` calls
    // fired inside the same engine tick (= an AUTO chord resolves N notes at once), the renderer's
    // `getJudgeCombo()` peek inside `drainWebUISignals` only saw the LAST publish — the others got overwritten
    // on the latch — so only the right-most lane's bomb / FC update fired. The queue must surface every publish
    // verbatim and in publish order so the host can fan one bomb sprite per chord note.
    const signals = createPlayerStateSignals(1);
    expect(signals.drainPendingJudgeCombos()).toEqual([]);

    // Simulate an AUTO chord: three lanes resolve PERFECT in one tick.
    signals.publishJudgeCombo('PERFECT', 1, '11', 100);
    signals.publishJudgeCombo('PERFECT', 2, '12', 100);
    signals.publishJudgeCombo('PERFECT', 3, '13', 100);

    const drained = signals.drainPendingJudgeCombos();
    expect(drained).toEqual([
      { judge: 'PERFECT', combo: 1, channel: '11', updatedAtMs: 100 },
      { judge: 'PERFECT', combo: 2, channel: '12', updatedAtMs: 100 },
      { judge: 'PERFECT', combo: 3, channel: '13', updatedAtMs: 100 },
    ]);
    // The latch still reflects the most recent publish for HUD readout — both APIs coexist.
    expect(signals.getJudgeCombo()).toEqual({ judge: 'PERFECT', combo: 3, channel: '13', updatedAtMs: 100 });
    // Drain is destructive: a second drain returns nothing until the next publish.
    expect(signals.drainPendingJudgeCombos()).toEqual([]);

    // Drained snapshots are detached from the latch — a publish AFTER the drain must NOT mutate the values
    // that already came out of `drainPendingJudgeCombos`.
    signals.publishJudgeCombo('BAD', 0, '14', 200);
    expect(drained[2]).toEqual({ judge: 'PERFECT', combo: 3, channel: '13', updatedAtMs: 100 });
  });
});
