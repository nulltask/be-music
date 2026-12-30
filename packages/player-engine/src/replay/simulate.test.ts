import { createReplayRules } from './rules.ts';
import { describe, expect, test } from 'vite-plus/test';
import {
  BE_MUSIC_REPLAY_FORMAT,
  BE_MUSIC_REPLAY_VERSION,
  type BeMusicReplay,
  type ReplayInputEvent,
  type ReplayNote,
  parseReplay,
  serializeReplay,
} from './format.ts';
import {
  resolveBeatorajaDefaultTotal,
  resolveBeatorajaHardRecoverMultiplier,
  resolveDXGaugeUnit,
  resolveLR2DefaultTotal,
  resolveLR2HardDamageMultiplier,
  simulateReplay,
  simulateReplayRulesets,
  type RulesetId,
} from './simulate.ts';

function note(timeUs: number, overrides: Partial<ReplayNote> = {}): ReplayNote {
  return { channel: '11', type: 'normal', timeUs, ...overrides };
}

function down(timeUs: number, channels: string[] = ['11']): ReplayInputEvent {
  return { timeUs, action: 'down', channels, source: 0 };
}

function up(timeUs: number, channels: string[] = ['11']): ReplayInputEvent {
  return { timeUs, action: 'up', channels, source: 0 };
}

interface MakeReplayOverrides {
  notes?: ReplayNote[];
  inputs?: Array<ReplayInputEvent>;
  chart?: Partial<BeMusicReplay['chart']>;
  play?: Partial<BeMusicReplay['play']>;
}

function makeReplay(overrides: MakeReplayOverrides = {}): BeMusicReplay {
  const notes = overrides.notes ?? [];
  return {
    format: BE_MUSIC_REPLAY_FORMAT,
    version: BE_MUSIC_REPLAY_VERSION,
    clock: { unit: 'us', origin: 'chart-zero' },
    chart: {
      sourceFormat: 'bms',
      laneMode: '7 KEY SP',
      lnMode: 1,
      // LR2 #RANK 2 (NORMAL): internal percent 75; beatoraja reads sourceRank 2 → judgerank 75 %.
      judgeRank: { rank: { value: 2, unit: 'index' } },
      notes,
      ...overrides.chart,
    },
    inputs: overrides.inputs ?? [],
    play: {
      mode: 'manual',
      autoScratch: { p1: false, p2: false },
      rules: createReplayRules('lr2'),
      end: { reason: 'complete' },
      gauge: { p1: 'GROOVE' },
      ...overrides.play,
      inputSources: overrides.play?.inputSources ?? [{ id: 0, kind: 'key', device: 'keyboard', label: 'z' }],
    },
  };
}

/** One note at t = 1s, one press at `dmUs` before it (dm = noteTimeUs − inputTimeUs; positive = early). */
function simulateSingleNote(ruleset: RulesetId, dmUs: number) {
  return simulateReplay(makeReplay({ notes: [note(1_000_000)], inputs: [down(1_000_000 - dmUs)] }), { ruleset });
}

describe('simulateReplay mines', () => {
  // A note at 0.5 s (its PGREAT fills the gauge), then a mine at 1 s on the same lane.
  const filler = note(500_000);
  const mine = note(1_000_000, { type: 'mine', damage: 10 });
  /** How much the mine took off the final gauge: the run with it against the same run without it. */
  function mineDamage(
    ruleset: RulesetId,
    inputs: Array<ReplayInputEvent>,
    chart: Partial<BeMusicReplay['chart']> = {},
  ): number {
    const all = [down(500_000), up(510_000), ...inputs];
    const withMine = simulateReplay(makeReplay({ notes: [filler, mine], inputs: all, chart }), { ruleset });
    const without = simulateReplay(makeReplay({ notes: [filler], inputs: all, chart }), { ruleset });
    return Math.round((without.gauge.final - withMine.gauge.final) * 1000) / 1000;
  }

  test('LR2beta3 and That-Which-Must-Not-Be-Named, which imports its policy, reach a mine only ahead of the line', () => {
    // Pressed 3 ms after the crossing: no ruleset has a late press window.
    const late = [down(1_003_000), up(1_020_000)];
    expect(mineDamage('lr2', late)).toBe(0);
    expect(mineDamage('dx', late)).toBe(0);
    expect(mineDamage('beatoraja', late)).toBe(0);
    // Pressed 3 ms before and let go before the crossing: beatoraja damages only a key that is down at the crossing.
    const early = [down(997_000), up(999_000)];
    expect(mineDamage('lr2', early)).toBe(10);
    expect(mineDamage('dx', early)).toBeGreaterThan(0);
    expect(mineDamage('beatoraja', early)).toBe(0);
  });

  test('a mine hit counts one POOR under LR2 and That-Which-Must-Not-Be-Named and none under beatoraja, from one replay', () => {
    const replay = makeReplay({
      notes: [filler, mine],
      inputs: [down(500_000), up(510_000), down(900_000), up(1_100_000)],
    });
    const results = simulateReplayRulesets(replay);
    expect(results.lr2).toMatchObject({ judge: { pgreat: 1, poor: 1 }, minePoor: 1, maxCombo: 1, exScore: 2 });
    expect(results.dx).toMatchObject({ judge: { pgreat: 1, poor: 1 }, minePoor: 1, maxCombo: 1, exScore: 2 });
    expect(results.beatoraja).toMatchObject({ judge: { pgreat: 1, poor: 0 }, maxCombo: 1, exScore: 2 });
    expect(results.beatoraja).not.toHaveProperty('minePoor');
  });

  test('a key held through the crossing detonates a mine under every ruleset, once', () => {
    const held = [down(900_000), up(1_100_000)];
    expect(mineDamage('lr2', held)).toBe(10);
    expect(mineDamage('beatoraja', held)).toBe(10);
    expect(mineDamage('dx', held)).toBeGreaterThan(0);
  });

  test('at the same µs the input comes before the crossing', () => {
    // Down at the crossing's very µs is down as the mine crosses; up at that µs is not (beatoraja's hold-only rule).
    expect(mineDamage('beatoraja', [down(1_000_000), up(1_100_000)])).toBe(10);
    expect(mineDamage('beatoraja', [down(900_000), up(1_000_000)])).toBe(0);
  });

  test('a press outside the PGREAT window leaves the mine alone', () => {
    expect(mineDamage('lr2', [down(1_100_000), up(1_120_000)])).toBe(0);
  });

  test('a mine behind an LR2 negative-BPM reversal is frozen, even inside the PGREAT reach', () => {
    // The reversal at 0.998 s, 2 ms before the mine: neither a press nor a key held as the window opens sets it off.
    const chart = { reversalTimeUs: 998_000 };
    expect(mineDamage('lr2', [down(997_000), up(997_500)], chart)).toBe(0);
    expect(mineDamage('lr2', [down(970_000), up(1_100_000)], chart)).toBe(0);
    expect(mineDamage('beatoraja', [down(970_000), up(1_100_000)], chart)).toBe(0);
  });

  test('a press past an LR2 negative-BPM reversal does not detonate a mine on the mirrored clock', () => {
    // The reversal at 1.01 s: a press at 1.025 s reads 0.995 s on the mirrored judge clock, inside the mine's PGREAT
    // window, but the press leg is dead past the reversal.
    expect(mineDamage('lr2', [down(1_025_000), up(1_030_000)], { reversalTimeUs: 1_010_000 })).toBe(0);
  });
});

describe('simulateReplay', () => {
  test('a single note hit dead-on scores PGREAT on every ruleset', () => {
    const replay = makeReplay({ notes: [note(1_000_000)], inputs: [down(1_000_000)] });
    const results = simulateReplayRulesets(replay);
    for (const ruleset of ['lr2', 'beatoraja', 'dx', 'plugout'] as const) {
      const result = results[ruleset]!;
      expect(result.judge, ruleset).toEqual({ pgreat: 1, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 });
      expect(result.exScore, ruleset).toBe(2);
      expect(result.maxCombo, ruleset).toBe(1);
      expect(result.noteCount, ruleset).toBe(1);
      // A one-note chart's gauge gain saturates every normal gauge.
      expect(result.gauge.final, ruleset).toBe(100);
      expect(result.gauge.cleared, ruleset).toBe(true);
    }
    // Revision 2: the mine rules changed (LR2's press and window-entry legs, beatoraja's hold-only rule).
    expect(results.lr2!.ruleset).toBe('lr2/0');
    expect(results.beatoraja!.ruleset).toBe('beatoraja/0');
    expect(results.dx!.ruleset).toBe('dx/0');
    expect(results.lr2!.score).toBe(200000); // (4 PG × 50000) / 1 note
    expect(results.lr2!.djLevel).toBe('AAA');
    expect(results.beatoraja!.score).toBeUndefined(); // money score is LR2-only
  });

  test('a re-simulated result is no result a replay caches: that is only what the engine itself had', () => {
    const replay = makeReplay({ notes: [note(1_000_000)], inputs: [down(1_000_000)] });
    const native = simulateReplay(replay, { ruleset: 'lr2' });
    expect(() => parseReplay(serializeReplay({ ...replay, results: { native } }))).toThrow(
      "results.native.ruleset: expected 'be-music/native'",
    );
  });

  test('LR2 RANK 2 windows: PGREAT ±18ms / GREAT ±40ms / GOOD ±100ms / BAD ±200ms, inclusive', () => {
    expect(simulateSingleNote('lr2', 18_000).judge.pgreat).toBe(1);

    const fastGreat = simulateSingleNote('lr2', 19_000);
    expect(fastGreat.judge.great).toBe(1);
    expect(fastGreat.fast).toBe(1); // positive dm = early press = FAST
    expect(fastGreat.slow).toBe(0);

    expect(simulateSingleNote('lr2', 40_000).judge.great).toBe(1);
    expect(simulateSingleNote('lr2', 41_000).judge.good).toBe(1);
    expect(simulateSingleNote('lr2', 100_000).judge.good).toBe(1);

    const bad = simulateSingleNote('lr2', 101_000);
    expect(bad.judge.bad).toBe(1);
    expect(bad.judge.poor).toBe(0); // the BAD consumed the note

    // Late presses mirror the early windows and count as SLOW.
    const slowGreat = simulateSingleNote('lr2', -19_000);
    expect(slowGreat.judge.great).toBe(1);
    expect(slowGreat.slow).toBe(1);
    expect(slowGreat.fast).toBe(0);
  });

  test('LR2: outside BAD but inside the early-only MS window is an empty POOR that leaves the note', () => {
    const result = simulateSingleNote('lr2', 201_000);
    expect(result.judge.emptyPoor).toBe(1);
    expect(result.judge.bad).toBe(0);
    expect(result.judge.poor).toBe(1); // the untouched note eventually misses
    expect(result.maxCombo).toBe(0);
  });

  test('That-Which-Must-Not-Be-Named windows: ±16.67ms PGREAT / ±33.33ms GREAT / ±116.67ms GOOD / ±250ms BAD', () => {
    expect(simulateSingleNote('dx', 16_667).judge.pgreat).toBe(1);
    expect(simulateSingleNote('dx', 16_668).judge.great).toBe(1);
    expect(simulateSingleNote('dx', 33_333).judge.great).toBe(1);
    expect(simulateSingleNote('dx', 33_334).judge.good).toBe(1);
    expect(simulateSingleNote('dx', 116_667).judge.good).toBe(1);
    expect(simulateSingleNote('dx', 116_668).judge.bad).toBe(1);
    expect(simulateSingleNote('dx', 250_000).judge.bad).toBe(1);

    const beyondBad = simulateSingleNote('dx', 250_001);
    expect(beyondBad.judge.emptyPoor).toBe(1);
    expect(beyondBad.judge.poor).toBe(1);
  });

  test('beatoraja #RANK 2 scales the SEVENKEYS PGREAT window to ±15ms (20ms × 0.75)', () => {
    expect(simulateSingleNote('beatoraja', 15_000).judge.pgreat).toBe(1);
    expect(simulateSingleNote('beatoraja', 15_001).judge.great).toBe(1);
    expect(simulateSingleNote('beatoraja', -15_000).judge.pgreat).toBe(1);
  });

  test('unplayed notes miss as POOR and drain the gauge', () => {
    const replay = makeReplay({ notes: [note(1_000_000), note(2_000_000)] });
    const results = simulateReplayRulesets(replay);
    for (const ruleset of ['lr2', 'beatoraja', 'dx', 'plugout'] as const) {
      const result = results[ruleset]!;
      expect(result.judge.poor, ruleset).toBe(2);
      expect(result.exScore, ruleset).toBe(0);
      expect(result.maxCombo, ruleset).toBe(0);
      expect(result.gauge.cleared, ruleset).toBe(false);
    }
    expect(results.lr2!.gauge.final).toBeCloseTo(8, 6); // 20 − 6 − 6
  });

  test('a press 900ms early: LR2 empty POOR; beatoraja is outside its MS window and does nothing', () => {
    const replay = makeReplay({ notes: [note(2_000_000)], inputs: [down(1_100_000)] });

    const lr2 = simulateReplay(replay, { ruleset: 'lr2' });
    expect(lr2.judge.emptyPoor).toBe(1);
    expect(lr2.judge.poor).toBe(1); // the note itself still misses

    const beatoraja = simulateReplay(replay, { ruleset: 'beatoraja' });
    expect(beatoraja.judge.emptyPoor).toBe(0); // MS window is only 500ms early
    expect(beatoraja.judge.poor).toBe(1);
  });

  test('LR2 re-judge chain continues through BADs inside reach', () => {
    const replay = makeReplay({
      notes: [note(1_000_000), note(1_050_000), note(1_100_000)],
      inputs: [down(850_000)], // dm = +150ms / +200ms / +250ms
    });

    const lr2 = simulateReplay(replay, { ruleset: 'lr2' });
    expect(lr2.judge.bad).toBe(2); // notes 1 & 2; note 3 sits beyond the ±200ms BAD window
    expect(lr2.judge.poor).toBe(1); // note 3 eventually misses
    expect(lr2.judge.emptyPoor).toBe(0);
    expect(lr2.maxCombo).toBe(0);

    // beatoraja has no multi-BAD: the same press consumes exactly one note.
    const beatoraja = simulateReplay(replay, { ruleset: 'beatoraja' });
    expect(beatoraja.judge.bad).toBe(1);
    expect(beatoraja.judge.poor).toBe(2);
  });

  test('beatoraja note selection: combo picks the in-GOOD-reach later note, lowest the earliest', () => {
    // First note is 120ms late (outside GOOD ±112.5ms), second is 40ms early (GREAT).
    const replay = makeReplay({
      notes: [note(1_000_000), note(1_160_000)],
      inputs: [down(1_120_000)],
    });

    const combo = simulateReplay(replay, { ruleset: 'beatoraja' }); // beatoraja default algorithm
    expect(combo.judge).toEqual({ pgreat: 0, great: 1, good: 0, bad: 0, poor: 1, emptyPoor: 0 });

    const lowest = simulateReplay(replay, { ruleset: 'beatoraja', judgeAlgorithm: 'lowest' });
    expect(lowest.judge).toEqual({ pgreat: 0, great: 0, good: 0, bad: 1, poor: 1, emptyPoor: 0 });
  });

  test('LN (mode 1): head press held to the tail judges exactly once', () => {
    for (const ruleset of ['lr2', 'beatoraja'] as const) {
      const heldToEnd = simulateReplay(
        makeReplay({
          notes: [note(1_000_000, { type: 'long', endTimeUs: 2_000_000, lnMode: 1 })],
          inputs: [down(1_000_000)], // never released — the hold survives to the tail
        }),
        { ruleset },
      );
      expect(heldToEnd.judge, ruleset).toEqual({ pgreat: 1, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 });
      expect(heldToEnd.exScore, ruleset).toBe(2);
      expect(heldToEnd.noteCount, ruleset).toBe(1);
      expect(heldToEnd.maxCombo, ruleset).toBe(1);

      const releasedAfterEnd = simulateReplay(
        makeReplay({
          notes: [note(1_000_000, { type: 'long', endTimeUs: 2_000_000, lnMode: 1 })],
          inputs: [down(1_000_000), up(2_100_000)],
        }),
        { ruleset },
      );
      expect(releasedAfterEnd.judge.pgreat, ruleset).toBe(1);
      expect(releasedAfterEnd.exScore, ruleset).toBe(2);
    }
  });

  test('LN (mode 1): an early release is a single BAD', () => {
    const result = simulateReplay(
      makeReplay({
        notes: [note(1_000_000, { type: 'long', endTimeUs: 2_000_000, lnMode: 1 })],
        inputs: [down(1_000_000), up(1_200_000)], // released 800ms before the tail
      }),
      { ruleset: 'lr2' },
    );
    expect(result.judge).toEqual({ pgreat: 0, great: 0, good: 0, bad: 1, poor: 0, emptyPoor: 0 });
    expect(result.exScore).toBe(0);
  });

  test('CN (mode 2): every ruleset judges head and tail', () => {
    const replay = makeReplay({
      notes: [note(1_000_000, { type: 'long', endTimeUs: 2_000_000, lnMode: 2 })],
      inputs: [down(1_000_000), up(2_000_000)],
    });

    for (const ruleset of ['beatoraja', 'lr2'] as const) {
      const result = simulateReplay(replay, { ruleset });
      expect(result.judge.pgreat).toBe(2);
      expect(result.exScore).toBe(4);
      expect(result.noteCount).toBe(2); // counts head + tail
      expect(result.maxCombo).toBe(2);
    }
  });

  test('That-Which-Must-Not-Be-Named: a BAD on a charge-note head skips the tail judgment', () => {
    const result = simulateReplay(
      makeReplay({
        notes: [note(1_000_000, { type: 'long', endTimeUs: 2_000_000, lnMode: 2 })],
        inputs: [down(800_000)], // +200ms: inside BAD, outside GOOD
      }),
      { ruleset: 'dx' },
    );
    expect(result.judge.bad).toBe(1);
    expect(result.judge.poor).toBe(0); // no tail judgment at all
    expect(result.judge.pgreat).toBe(0);
    expect(result.noteCount).toBe(2); // the denominator still counts head + tail
  });

  test('HARD fails mid-play at 0 and stays failed; GROOVE bottoms out at its 2 % floor', () => {
    const hard = simulateReplay(
      makeReplay({
        notes: [note(1_000_000), note(3_000_000)],
        inputs: [down(850_000), down(2_850_000)], // two +150ms BADs at ×10 damage (tiny note count)
        play: { gauge: { p1: 'HARD' } },
      }),
      { ruleset: 'lr2' },
    );
    expect(hard.judge.bad).toBe(2);
    expect(hard.gauge.type).toBe('HARD');
    expect(hard.gauge.final).toBe(0);
    expect(hard.gauge.failedMidPlay).toBe(true);
    expect(hard.gauge.cleared).toBe(false);

    const groove = simulateReplay(
      makeReplay({
        notes: [note(1_000_000), note(2_000_000), note(3_000_000), note(4_000_000), note(5_000_000)],
      }),
      { ruleset: 'lr2' },
    );
    expect(groove.judge.poor).toBe(5);
    expect(groove.gauge.final).toBe(2); // GROOVE's soft floor — it never dies
    expect(groove.gauge.failedMidPlay).toBeUndefined();
    expect(groove.gauge.cleared).toBe(false);
  });

  test('auto play scores every note PGREAT and clears', () => {
    const result = simulateReplay(
      makeReplay({
        notes: [note(1_000_000), note(2_000_000)],
        play: { mode: 'auto', rules: createReplayRules('lr2') },
      }),
      {
        ruleset: 'lr2',
      },
    );
    expect(result.judge).toEqual({ pgreat: 2, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 });
    expect(result.maxCombo).toBe(2);
    expect(result.gauge.final).toBe(100);
    expect(result.gauge.cleared).toBe(true);
  });

  test('autoScratch auto-plays the scratch channel without inputs', () => {
    const notes = [note(1_000_000, { channel: '16' })];

    const auto = simulateReplay(makeReplay({ notes, play: { autoScratch: { p1: true, p2: true } } }), {
      ruleset: 'lr2',
    });
    expect(auto.judge.pgreat).toBe(1);
    expect(auto.judge.poor).toBe(0);

    const manual = simulateReplay(makeReplay({ notes }), { ruleset: 'lr2' });
    expect(manual.judge.pgreat).toBe(0);
    expect(manual.judge.poor).toBe(1);
  });
});

describe('ruleset helpers', () => {
  test('resolveLR2DefaultTotal follows the OpenLR2 piecewise formula (×0.8)', () => {
    expect(resolveLR2DefaultTotal(0)).toBeCloseTo(160, 9);
    expect(resolveLR2DefaultTotal(500)).toBeCloseTo(256, 9); // ((500 − 400) / 2.5 + 280) × 0.8
    expect(resolveLR2DefaultTotal(1000)).toBeCloseTo(352, 9); // ((1000 − 600) / 5 + 360) × 0.8
  });

  test('resolveBeatorajaDefaultTotal floors at 260', () => {
    expect(resolveBeatorajaDefaultTotal(10)).toBe(260);
    expect(resolveBeatorajaDefaultTotal(2000)).toBeCloseTo((7.605 * 2000) / (0.01 * 2000 + 6.5), 9); // ≈ 573.96
  });

  test('resolveThat-Which-Must-Not-Be-NamedGaugeUnit rounds to the nearest 0.02 %', () => {
    expect(resolveDXGaugeUnit(100)).toBeCloseTo(2.6, 9); // 260 / 100
    expect(resolveDXGaugeUnit(338)).toBeCloseTo(0.76, 9); // 260 / 338 ≈ 0.769 → 0.76
    expect(resolveDXGaugeUnit(1000)).toBeCloseTo(0.46, 9); // 760.5 / 1650 ≈ 0.461 → 0.46
  });

  test('LR2 hard damage / beatoraja hard recovery multipliers', () => {
    expect(resolveLR2HardDamageMultiplier(240, 1000)).toBe(1); // fix1 = 1, fix2 = 1
    expect(resolveLR2HardDamageMultiplier(160, 2)).toBe(10); // tiny charts hit the fix2 = 10 cap
    expect(resolveBeatorajaHardRecoverMultiplier(300, 2000)).toBeCloseTo(0.14 / 0.15, 9);
    expect(resolveBeatorajaHardRecoverMultiplier(160, 100)).toBe(0); // 2 × TOTAL − 320 = 0
  });
});

test.each(['lr2', 'beatoraja', 'dx', 'plugout'] as const)(
  '%s re-simulates strict zero-total from the typed play setting',
  (ruleset) => {
    const replay = makeReplay({
      chart: { sourceFormat: 'bmson', total: { value: 0, unit: 'percent' } },
      notes: [note(500_000)],
      inputs: [down(500_000)],
    });
    const legacy = simulateReplay(replay, { ruleset });
    replay.play.bmsonTotalMode = 'spec';
    const strict = simulateReplay(parseReplay(serializeReplay(replay)), { ruleset });
    expect(strict.gauge.final).toBe(ruleset === 'dx' ? 22 : 20);
    expect(strict.gauge.final).toBeLessThan(legacy.gauge.final);
    expect(strict.exScore).toBe(legacy.exScore);
  },
);

test('a press marked as ahead of a #CONDITIONAL block is judged like any other on a chart without one', () => {
  // 300 ms ahead of the note: an empty POOR under beatoraja, which the mark would take away.
  const notes = [note(1_000_000)];
  const judged = (undecided?: ReplayInputEvent['undecided']) =>
    simulateReplay(makeReplay({ notes, inputs: [{ ...down(700_000), undecided }, up(720_000)] }), {
      ruleset: 'beatoraja',
    }).judge;
  expect(judged()).toMatchObject({ emptyPoor: 1 });
  for (const undecided of [{}, { waited: true }, { noteTimeUs: 5_000_000 }] as const)
    expect(judged(undecided)).toEqual(judged());
});
