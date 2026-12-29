import { countReplayNotes } from './rulesets.ts';
import { parseBMS, parseBmson } from '@be-music/chart-parser';
import type { BeMusicJSON } from '@be-music/chart-source';
import type { LongNoteMode } from '@be-music/chart-model';
import { describe, expect, test } from 'vite-plus/test';
import {
  observePlay,
  type CharacterizationDriver,
  type PlayObservation,
  type ScriptStep,
} from '../core/characterization/harness.ts';
import { LONG_NOTE_OVERRIDES, type LongNoteOverride } from '../core/long-note-override.ts';
import { resolvePlayChart, type PlayerOptions } from '../index.ts';
import { RULESET_IDS, type RulesetId } from '../ruleset/index.ts';
import { parseReplay, serializeReplay, type ReplayNote } from './format.ts';
import { resolveReplayNoteStatistics } from './note-statistics.ts';
import { simulateReplay } from './simulate.ts';

/*
 * ADR 0063: a ruleset evaluates a chart's notes and never changes what they are. These plays run every long-note kind
 * under every ruleset, live and re-judged.
 */

const KINDS = { LN: 1, CN: 2, HCN: 3, HLN: 4 } as const satisfies Record<string, LongNoteMode>;
type Kind = keyof typeof KINDS;
const KIND_NAMES = Object.keys(KINDS) as Kind[];
const UNITS: Readonly<Record<Kind, number>> = { LN: 1, CN: 2, HCN: 2, HLN: 1 };
const MATRIX = RULESET_IDS.flatMap((ruleset) => KIND_NAMES.map((kind) => [ruleset, kind] as const));

/**
 * BPM 240, a measure a second. A tap on 13 at 0.5 s nobody presses (so a survival gauge has room to gain), the long note
 * on `channel` from 1 s to 3 s, a tap on 12 at 4 s.
 */
function bmsChart(kind: Kind, channel = '11', extra: readonly string[] = []): BeMusicJSON {
  return parseBMS(
    [
      '#PLAYER 1',
      '#BPM 240',
      '#RANK 2',
      '#TOTAL 20',
      '#WAV01 head.wav',
      '#WAV02 tap.wav',
      `#${kind}OBJ ZZ`,
      '#00013:0002',
      `#001${channel}:01`,
      `#003${channel}:ZZ`,
      '#00412:02',
      ...extra,
    ].join('\n'),
  );
}

/** The same chart in bmson, the kind given by `info.ln_type` or by the note's own `t`. */
function bmsonChart(kind: Kind, by: 'ln_type' | 't'): BeMusicJSON {
  const mode = KINDS[kind];
  return parseBmson(
    JSON.stringify({
      version: '1.0.0',
      info: {
        title: 'long note',
        init_bpm: 240,
        judge_rank: 100,
        total: 100,
        resolution: 240,
        mode_hint: 'beat-7k',
        ...(by === 'ln_type' ? { ln_type: mode } : { ln_type: mode === 1 ? 2 : 1 }),
      },
      lines: [0, 1, 2, 3, 4, 5].map((measure) => ({ y: measure * 960 })),
      sound_channels: [
        { name: 'head.wav', notes: [{ x: 1, y: 960, l: 1920, c: false, ...(by === 't' ? { t: mode } : {}) }] },
        {
          name: 'tap.wav',
          notes: [
            { x: 3, y: 480, l: 0, c: false },
            { x: 2, y: 3840, l: 0, c: false },
          ],
        },
      ],
    }),
  );
}

const down = (atMs: number, lane = '11'): ScriptStep => ({ atMs, down: [lane] });
const up = (atMs: number, lane = '11'): ScriptStep => ({ atMs, up: [lane] });
const LAST_TAP = [down(4000, '12'), up(4060, '12')];

const SCRIPTS = {
  held: [down(1000), up(3000), ...LAST_TAP],
  'early head': [down(970), up(3000), ...LAST_TAP],
  'late head': [down(1030), up(3000), ...LAST_TAP],
  'missed head': [...LAST_TAP],
  'missed head, pressed later': [down(2000), up(3000), ...LAST_TAP],
  'let go early': [down(1000), up(1500), ...LAST_TAP],
  'let go and pressed again': [down(1000), up(1500), down(1900), up(3000), ...LAST_TAP],
  'let go twice': [down(1000), up(1400), down(1700), up(2100), down(2500), up(3000), ...LAST_TAP],
  'let go just before the tail': [down(1000), up(2990), ...LAST_TAP],
  'held past the tail': [down(1000), up(3500), ...LAST_TAP],
} satisfies Record<string, ScriptStep[]>;
type Script = keyof typeof SCRIPTS;

/** A gauge with room to gain and to drain on a chart this short. */
const GAUGES = { lr2: 'GROOVE', beatoraja: 'GROOVE', dx: 'HARD', plugout: 'HARD' } as const satisfies Record<
  RulesetId,
  PlayerOptions['gauge']
>;

async function play(
  chart: BeMusicJSON,
  ruleset: RulesetId,
  script: readonly ScriptStep[],
  options: PlayerOptions = {},
  driver: CharacterizationDriver = 'manual',
): Promise<PlayObservation> {
  const run = await observePlay({
    driver,
    chart,
    options: { judgeRuleset: ruleset, gauge: GAUGES[ruleset], ...options },
    script,
    reportsKeyReleases: true,
  });
  expect(run.outcome).toBe('completed');
  return run;
}

const longNotes = (run: PlayObservation): ReplayNote[] =>
  run.replay!.chart.notes.filter((note) => note.type === 'long');
/** The sounds a play started, with their times. */
const triggers = (run: PlayObservation): string[] => run.audio.filter((entry) => entry.includes('trigger'));
const gaugeOf = (run: PlayObservation): number => run.summary!.gauge!.current;
const judgments = (run: PlayObservation) => {
  const { perfect, great, good, bad, poor, emptyPoor } = run.summary!;
  return { pgreat: perfect, great, good, bad, poor, emptyPoor };
};

/** A play and its own replay, read back from its file, judge alike. */
function expectReplayAgrees(run: PlayObservation, ruleset: RulesetId): void {
  const simulated = simulateReplay(parseReplay(serializeReplay(run.replay!)), { ruleset });
  expect(simulated.judge).toEqual(judgments(run));
  expect(simulated.exScore).toBe(run.summary!.exScore);
  expect(simulated.noteCount).toBe(run.summary!.total);
  expect(simulated.gauge.final).toBeCloseTo(gaugeOf(run), 3);
}

describe('a long note keeps its kind under every ruleset', () => {
  test.each(MATRIX)('%s / %s: kind, judgments and theoretical score', async (ruleset, kind) => {
    const run = await play(bmsChart(kind), ruleset, SCRIPTS.held);
    expect(longNotes(run)).toEqual([expect.objectContaining({ lnMode: KINDS[kind], timeUs: 1e6, endTimeUs: 3e6 })]);
    expect(longNotes(run)[0]!.sourceLNMode).toBeUndefined();
    expect(run.summary!.total).toBe(2 + UNITS[kind]);
    // Everything but the tap on 13 is a PGREAT.
    expect(judgments(run)).toMatchObject({ pgreat: 1 + UNITS[kind], bad: 0, poor: 1 });
    const statistics = resolveReplayNoteStatistics(run.replay!);
    expect(statistics.chart).toEqual(statistics.effective);
    expect(statistics.played).toEqual(statistics.effective);
    expect(statistics.effective).toMatchObject({ notes: 3, judgmentUnits: 2 + UNITS[kind] });
    expect(statistics.effective.kinds.long[KINDS[kind]]).toBe(1);
  });

  test.each(KIND_NAMES)('%s: changing only the ruleset changes neither the notes nor the sounds', async (kind) => {
    const first = await play(bmsChart(kind), 'lr2', SCRIPTS.held);
    for (const ruleset of RULESET_IDS) {
      const other = await play(bmsChart(kind), ruleset, SCRIPTS.held);
      expect(other.replay!.chart.notes).toEqual(first.replay!.chart.notes);
      expect(other.replay!.chart.chartFingerprint).toBe(first.replay!.chart.chartFingerprint);
      expect(triggers(other)).toEqual(triggers(first));
    }
  });

  test.each(MATRIX)('%s / %s: AUTO PLAY takes every judgment', async (ruleset, kind) => {
    const run = await play(bmsChart(kind), ruleset, [], {}, 'auto');
    expect(run.summary).toMatchObject({ perfect: 2 + UNITS[kind], total: 2 + UNITS[kind], bad: 0, poor: 0 });
    expectReplayAgrees(run, ruleset);
  });

  test.each(MATRIX)('%s / %s: AUTO SCRATCH plays it on the scratch', async (ruleset, kind) => {
    const run = await play(bmsChart(kind, '16'), ruleset, LAST_TAP, { autoScratch: true });
    expect(longNotes(run)[0]!.lnMode).toBe(KINDS[kind]);
    // Only the tap on 13 is missed, however the ruleset counts the notes AUTO SCRATCH plays.
    expect(run.summary).toMatchObject({ bad: 0, poor: 1 });
    expectReplayAgrees(run, ruleset);
  });
});

describe('live play and replay agree', () => {
  const cases = MATRIX.flatMap(([ruleset, kind]) =>
    (Object.keys(SCRIPTS) as Script[]).map((script) => [ruleset, kind, script] as const),
  );
  test.each(cases)('%s / %s: %s', async (ruleset, kind, script) => {
    const run = await play(bmsChart(kind), ruleset, SCRIPTS[script]);
    expectReplayAgrees(run, ruleset);
    const { pgreat, great, good, bad, poor } = judgments(run);
    // AC and plugout judge no tail after a head they count BAD or miss.
    const tailSkipped = (ruleset === 'dx' || ruleset === 'plugout') && UNITS[kind] === 2 && script.startsWith('missed');
    expect(pgreat + great + good + bad + poor).toBe(run.summary!.total - (tailSkipped ? 1 : 0));
  });

  test.each(MATRIX)('%s / %s on the scratch, let go early', async (ruleset, kind) => {
    const run = await play(bmsChart(kind, '16'), ruleset, [down(1000, '16'), up(1500, '16'), ...LAST_TAP]);
    expectReplayAgrees(run, ruleset);
  });
});

describe('a note close behind a long note on its lane', () => {
  // The next tap, 125 ms after the tail, is pressed while the long note still passes (let go at 1.5 s).
  const script = [down(1000), up(1500), down(2980), up(3040), ...LAST_TAP];
  test.each(MATRIX)('%s / %s: live play and replay agree', async (ruleset, kind) => {
    const run = await play(bmsChart(kind, '11', ['#00311:0001000000000000']), ruleset, script);
    expectReplayAgrees(run, ruleset);
    expect(run.summary!.total).toBe(3 + UNITS[kind]);
  });
});

describe.each(RULESET_IDS)('HLN under %s', (ruleset) => {
  const hln = (script: Script) => play(bmsChart('HLN'), ruleset, SCRIPTS[script]);

  test('one judgment, its head: nothing that follows adds or changes one', async () => {
    const held = judgments(await hln('held'));
    for (const script of [
      'let go early',
      'let go and pressed again',
      'let go twice',
      'let go just before the tail',
      'held past the tail',
    ] as const) {
      const { emptyPoor: _emptyPoor, ...scored } = judgments(await hln(script));
      expect(held, script).toMatchObject(scored);
    }
  });

  test('the head is judged by the press: early, late or missed', async () => {
    const held = judgments(await hln('held'));
    for (const script of ['early head', 'late head'] as const) {
      const judged = judgments(await hln(script));
      expect(judged.pgreat, script).toBe(held.pgreat - 1);
      expect(judged.great + judged.good, script).toBe(1);
    }
    expect(judgments(await hln('missed head'))).toMatchObject({ pgreat: held.pgreat - 1, poor: held.poor + 1 });
  });

  test('the gauge gains while it is held and drains while it is not', async () => {
    const held = await hln('held');
    const again = await hln('let go and pressed again');
    const letGo = await hln('let go early');
    const missed = await hln('missed head');
    const ln = await play(bmsChart('LN'), ruleset, SCRIPTS.held);
    expect(gaugeOf(held)).toBeGreaterThan(gaugeOf(ln));
    expect(gaugeOf(held)).toBeGreaterThan(gaugeOf(again));
    expect(gaugeOf(again)).toBeGreaterThan(gaugeOf(letGo));
    expect(gaugeOf(letGo)).toBeGreaterThan(gaugeOf(missed));
  });

  test('the ticks stop at the tail', async () => {
    const held = gaugeOf(await hln('held'));
    expect(gaugeOf(await hln('held past the tail'))).toBeCloseTo(held, 6);
  });
});

describe('Long Note Override', () => {
  const OVERRIDDEN: Readonly<Record<LongNoteOverride, Kind | undefined>> = {
    AUTO: undefined,
    FORCE_LN: 'LN',
    FORCE_CN: 'CN',
    FORCE_HCN: 'HCN',
  };
  const cases = MATRIX.flatMap(([ruleset, kind]) =>
    LONG_NOTE_OVERRIDES.map((override) => [ruleset, kind, override] as const),
  );

  test.each(cases)('%s / %s / %s plays as the chart of the forced kind', async (ruleset, kind, override) => {
    const chart = bmsChart(kind);
    const before = structuredClone(chart);
    const forced = OVERRIDDEN[override] ?? kind;
    const run = await play(chart, ruleset, SCRIPTS['let go and pressed again'], { longNoteOverride: override });
    const plain = await play(bmsChart(forced), ruleset, SCRIPTS['let go and pressed again']);
    expect(run.summary).toEqual(plain.summary);
    expect(run.judges).toEqual(plain.judges);
    expect(run.audio).toEqual(plain.audio);
    expect(chart).toEqual(before);
    expectReplayAgrees(run, ruleset);

    const [note] = longNotes(run);
    expect(note!.lnMode).toBe(KINDS[forced]);
    expect(note!.sourceLNMode).toBe(forced === kind ? undefined : KINDS[kind]);
    expect(run.replay!.play.longNoteOverride).toBe(override === 'AUTO' ? undefined : override);
    expect(run.replay!.play.longNoteOverrideChangeCount ?? 0).toBe(forced === kind ? 0 : 1);
    const statistics = resolveReplayNoteStatistics(run.replay!);
    expect(statistics.chart.judgmentUnits).toBe(2 + UNITS[kind]);
    expect(statistics.effective.judgmentUnits).toBe(2 + UNITS[forced]);
  });

  test('the chart keeps its identity', async () => {
    const chart = (await play(bmsChart('CN'), 'lr2', SCRIPTS.held)).replay!.chart;
    const forced = (await play(bmsChart('CN'), 'lr2', SCRIPTS.held, { longNoteOverride: 'FORCE_LN' })).replay!.chart;
    expect(chart.chartFingerprint).toMatch(/^bmfp0:/u);
    expect(forced.chartFingerprint).toBe(chart.chartFingerprint);
    expect(forced.playFingerprint).toBe(chart.playFingerprint);
    expect(countReplayNotes(forced)).toBe(countReplayNotes(chart));
  });

  test('dummy long notes stay as they are', async () => {
    const chart = parseBMS(
      [
        '#BPM 240',
        '#LNTYPE 1',
        '#WAV01 a.wav',
        '#WAVZZ b.wav',
        '#LNMODE 2',
        '#00151:01',
        '#00251:01',
        '#00312:01',
      ].join('\n'),
    );
    const run = await play(chart, 'lr2', [], { longNoteOverride: 'FORCE_LN' });
    expect(run.summary!.total).toBe(2);
  });
});

describe('BMS and bmson give the same play', () => {
  test.each(MATRIX)('%s / %s', async (ruleset, kind) => {
    const script = SCRIPTS['let go and pressed again'];
    const byType = await play(bmsonChart(kind, 'ln_type'), ruleset, script);
    const byNote = await play(bmsonChart(kind, 't'), ruleset, script);
    const bmsRun = await play(bmsChart(kind), ruleset, script);
    const shape = (run: PlayObservation) =>
      run.replay!.chart.notes.map(({ channel, type, timeUs, endTimeUs, lnMode }) => ({
        channel,
        type,
        timeUs,
        endTimeUs,
        lnMode: lnMode ?? (type === 'long' ? run.replay!.chart.lnMode : undefined),
      }));
    for (const bmson of [byType, byNote]) {
      expect(shape(bmson)).toEqual(shape(bmsRun));
      expect(bmson.summary!.total).toBe(bmsRun.summary!.total);
      // The POOR BGA follows the judge rank, which the formats give in different units.
      const longNoteUI = (run: PlayObservation) => run.ui.filter((entry) => !entry.includes('poor-bga'));
      expect(longNoteUI(bmson)).toEqual(longNoteUI(bmsRun));
      expect(triggers(bmson)).toHaveLength(triggers(bmsRun).length);
    }
    expect(byNote.summary).toEqual(byType.summary);
  });
});

describe('#CONDITIONAL branches', () => {
  // Each branch plays its long note in its own kind: a missed tap on 13 takes the second branch, whose HLN replaces the
  // default's CN at 2 s.
  const chart = () =>
    parseBMS(
      [
        '#PLAYER 1',
        '#BPM 240',
        '#RANK 2',
        '#TOTAL 20',
        '#WAV01 head.wav',
        '#CNOBJ YY',
        '#HLNOBJ ZZ',
        '#00013:0001',
        '#CONDITIONAL 2',
        '#WHEN MISS>=1',
        '#00211:01',
        '#00311:ZZ',
        '#DEFAULT',
        '#00211:01',
        '#00311:YY',
        '#ENDCONDITIONAL',
        '#00412:01',
      ].join('\n'),
    );
  const playConditional = (ruleset: RulesetId, script: readonly ScriptStep[], options: PlayerOptions = {}) => {
    const { chart: played, randomDraws, conditionalChart } = resolvePlayChart(chart(), { conditionalBranches: true });
    return play(played, ruleset, script, { randomDraws, conditionalChart, ...options });
  };
  const missed = [down(2000), up(2400), ...LAST_TAP];
  const hit = [down(500, '13'), up(560, '13'), ...missed];

  test.each(RULESET_IDS)('%s: a branch is played in its own kind, live and on replay', async (ruleset) => {
    for (const [script, mode, units] of [
      [hit, KINDS.CN, 2],
      [missed, KINDS.HLN, 1],
    ] as const) {
      const run = await playConditional(ruleset, script);
      const statistics = resolveReplayNoteStatistics(run.replay!);
      // The chart is counted with its default branch, whichever was played.
      expect(statistics.chart.kinds.long).toEqual({ 1: 0, 2: 1, 3: 0, 4: 0 });
      expect(statistics.chart.judgmentUnits).toBe(4);
      expect(statistics.played.kinds.long[mode]).toBe(1);
      expect(statistics.played.judgmentUnits).toBe(2 + units);
      const simulated = simulateReplay(parseReplay(serializeReplay(run.replay!)), { ruleset });
      expect(simulated.judge).toEqual(judgments(run));
      expect(simulated.gauge.final).toBeCloseTo(gaugeOf(run), 3);
    }
  });

  test.each(RULESET_IDS)('%s: the override reaches every branch', async (ruleset) => {
    for (const script of [hit, missed]) {
      const run = await playConditional(ruleset, script, { longNoteOverride: 'FORCE_HCN' });
      expect(longNotes(run).map((note) => [note.lnMode, note.sourceLNMode])).toEqual(
        expect.arrayContaining([
          [3, KINDS.CN],
          [3, KINDS.HLN],
        ]),
      );
      expect(run.replay!.play.longNoteOverrideChangeCount).toBe(2);
      expect(resolveReplayNoteStatistics(run.replay!).played.judgmentUnits).toBe(4);
      const simulated = simulateReplay(parseReplay(serializeReplay(run.replay!)), { ruleset });
      expect(simulated.judge).toEqual(judgments(run));
    }
  });
});
