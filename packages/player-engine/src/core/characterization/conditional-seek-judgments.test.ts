import { parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import type { PlayerOptions } from '../engine-types.ts';
import { resolvePlayChart } from '../play-chart.ts';
import { command, observePlay, tap, type CharacterizationPlay, type ScriptStep } from './harness.ts';

/**
 * The notes a live seek leaves to judge on a chart with `#CONDITIONAL` blocks. A live play starts its judge afresh at
 * the second sought, so the blocks it passes read the values of a play that has judged nothing: the notes of the branches
 * they take are skipped before the target, as every other note is, and judged from it on.
 */

const RULESETS = ['lr2', 'beatoraja', '____', 'plugout'] as const;

/** `MISS<1` holds for a judge that starts afresh, so its `#WHEN` branch is taken; `MISS>0` leaves `#DEFAULT`. */
const TAKES_WHEN = 'MISS<1';
const TAKES_DEFAULT = 'MISS>0';

interface ConditionalChart {
  readonly condition?: string;
  /** The lines of the `#WHEN` branch: by default four notes on key 3, at 3, 3.25, 3.5 and 3.75 s. */
  readonly when?: readonly string[];
  readonly header?: readonly string[];
}

/** Notes on key 1 at 1, 5 and 7 s, and a block at 3 s whose `#DEFAULT` branch is a note on key 1. */
function chartWith({ condition = TAKES_WHEN, when = ['#00313:04040404'], header = [] }: ConditionalChart) {
  const source = [
    '#PLAYER 1',
    '#BPM 240',
    '#RANK 3',
    '#TOTAL 300',
    '#WAV01 a.wav',
    '#WAV04 when.wav',
    '#WAV05 default.wav',
    ...header,
    '#00111:01',
    '#CONDITIONAL 3',
    `#WHEN ${condition}`,
    ...when,
    '#DEFAULT',
    '#00311:05',
    '#ENDCONDITIONAL',
    '#00511:01',
    '#00711:01',
  ].join('\n');
  return resolvePlayChart(parseChart(source, 'bms'), { conditionalBranches: true });
}

interface Play extends ConditionalChart, Pick<CharacterizationPlay, 'captureAt'> {
  readonly driver?: CharacterizationPlay['driver'];
  readonly script?: readonly ScriptStep[];
  readonly options?: PlayerOptions;
}

async function play({ driver = 'manual', script = [], options, captureAt, ...source }: Play) {
  const { chart, randomDraws, conditionalChart } = chartWith(source);
  const observed = await observePlay({
    driver,
    chart,
    script: [...script].sort((left, right) => left.atMs - right.atMs),
    options: { judgeRuleset: 'lr2', endOnFailure: false, randomDraws, conditionalChart, ...options },
    ...(captureAt !== undefined ? { captureAt } : {}),
  });
  expect(observed.outcome).toBe('completed');
  return { ...observed, summary: observed.summary! };
}

const seekTo = (atMs: number, seconds: number): ScriptStep => command(atMs, { kind: 'seek', seconds });

/** The judgments made from `fromMs` on, each as its kind and lane. */
function judgmentsFrom(judges: readonly string[], fromMs: number): string[] {
  return judges.flatMap((entry) => {
    const [, at, judge, lane] = /^(\S+) (\S+) .*\bch=(\S+)/.exec(entry) ?? [];
    return at !== undefined && Number(at) >= fromMs ? [`${judge} ${lane}`] : [];
  });
}

describe.each(RULESETS)('a live seek past a block under %s', (judgeRuleset) => {
  test.each([
    ['the #WHEN branch', TAKES_WHEN, 7],
    ['#DEFAULT', TAKES_DEFAULT, 4],
  ])('judges nothing of %s before its target', async (_branch, condition, playedNoteCount) => {
    for (const atMs of [1500, 6000]) {
      const { judges, summary } = await play({ condition, options: { judgeRuleset }, script: [seekTo(atMs, 5)] });
      expect(judgmentsFrom(judges, atMs)).toEqual(['POOR 11', 'POOR 11']);
      expect(summary).toMatchObject({ total: 4, playedNoteCount, poor: 2, emptyPoor: 0, exScore: 0 });
    }
    const started = await play({ condition, options: { judgeRuleset, startAtSeconds: 5 } });
    expect(judgmentsFrom(started.judges, 0)).toEqual(['POOR 11', 'POOR 11']);
    expect(started.summary).toMatchObject({ total: 4, playedNoteCount, poor: 2, emptyPoor: 0 });
  });

  test('still judges the notes of the branch from its target on', async () => {
    // The notes at 3.5 and 3.75 s are left, the first right on the target: it is hit, and so is the one at 5 s.
    const { judges, summary } = await play({
      options: { judgeRuleset },
      script: [seekTo(1500, 3.5), ...tap(1500, '13'), ...tap(3000, '11')],
    });
    expect(judgmentsFrom(judges, 1500).sort()).toEqual(['PERFECT 11', 'PERFECT 13', 'POOR 11', 'POOR 13']);
    expect(summary).toMatchObject({ playedNoteCount: 7, perfect: 2, poor: 2, fullCombo: false });
  });

  test('judges the whole branch when its target is before the block', async () => {
    const script = [seekTo(500, 2.7), ...tap(800, '13'), ...tap(1050, '13'), ...tap(1300, '13'), ...tap(1550, '13')];
    const { judges, summary } = await play({ options: { judgeRuleset }, script });
    expect(judgmentsFrom(judges, 500).filter((entry) => entry.endsWith('13'))).toEqual(Array(4).fill('PERFECT 13'));
    expect(summary).toMatchObject({ playedNoteCount: 7, perfect: 4, poor: 2 });
  });
});

describe('the full combo of a live play that sought', () => {
  test('is not given for the notes left after a block it passed', async () => {
    const { summary } = await play({ script: [seekTo(1500, 5), ...tap(1500, '11'), ...tap(3500, '11')] });
    expect(summary).toMatchObject({ playedNoteCount: 7, perfect: 2, poor: 0, fullCombo: false });
  });

  test('is given when the seek skipped no note', async () => {
    // The seek back to 0.5 s puts the chart's 1 s at 1000 ms.
    const times = [1000, 3000, 3250, 3500, 3750, 5000, 7000];
    const lanes = ['11', '13', '13', '13', '13', '11', '11'];
    const script = [seekTo(500, 0.5), ...times.flatMap((atMs, index) => tap(atMs, lanes[index]!))];
    const { summary } = await play({ script });
    expect(summary).toMatchObject({ playedNoteCount: 7, perfect: 7, poor: 0, fullCombo: true });
  });
});

describe('the other notes of a branch', () => {
  test.each([
    ['mines', '#003D3:0A0A0A0A', 'landmines'],
    ['invisible notes', '#00333:04040404', 'invisibleNotes'],
  ] as const)('%s before the target stay judged, and those from it on do not', async (_kind, line, list) => {
    const { captured, summary } = await play({ when: [line], script: [seekTo(1500, 3.5)], captureAt: [3.5] });
    expect(captured!['3.5']![list].map((note) => note.split('@')[1])).toEqual(['3', '3.25']);
    expect(summary).toMatchObject({ playedNoteCount: 3, poor: 2, emptyPoor: 0 });
  });

  test.each([1, 2, 3] as const)('a long note held over the target is skipped whole (#LNMODE %i)', async (lnMode) => {
    // From 3.5 to 4.5 s; the key goes down over it and up again.
    const long = { when: ['#00353:0004', '#00453:0004'], header: [`#LNMODE ${lnMode}`] };
    const options: PlayerOptions = { judgeRuleset: 'beatoraja' };
    const { judges, summary, captured } = await play({
      ...long,
      options,
      script: [seekTo(1500, 4), ...tap(1700, '13', 200)],
      captureAt: [4],
    });
    expect(judgmentsFrom(judges, 1500).filter((entry) => entry.startsWith('POOR'))).toEqual(['POOR 11', 'POOR 11']);
    expect(summary).toMatchObject({ perfect: 0, great: 0, good: 0, bad: 0, poor: 2 });
    // It is hidden from its head on, as a long note outside a block is.
    expect(captured!['4']!.notes).toContain('13@3.5 until=14');
    // One whose head is on the target is played.
    const whole = await play({ ...long, options, script: [seekTo(1500, 3.5), ...tap(1500, '13', 1000)] });
    expect(judgmentsFrom(whole.judges, 1500)).not.toContain('POOR 13');
    expect(whole.summary.perfect).toBe(lnMode === 1 ? 1 : 2);
  });

  test('AUTO SCRATCH plays the scratches of the branch from the target on', async () => {
    const { judges, summary } = await play({
      when: ['#00316:04040404'],
      options: { autoScratch: true },
      script: [seekTo(1500, 3.5)],
    });
    expect(judgmentsFrom(judges, 1500)).toEqual(['PERFECT 16', 'PERFECT 16', 'POOR 11', 'POOR 11']);
    expect(summary).toMatchObject({ playedNoteCount: 7, perfect: 2, poor: 2 });
  });
});

describe('PRACTICE', () => {
  const range = { startMs: 3000, endMs: 5000, restBarsBefore: 0, restBarsAfter: 0, gauge: 'NORMAL' } as const;
  const escapeAt = (atMs: number): ScriptStep => command(atMs, { kind: 'interrupt', reason: 'escape' });

  test('a loop skips the notes of the branch before its start each time round', async () => {
    // The loop goes from 3.5 to 5 s, 1500 ms, with the notes at 3.5 and 3.75 s.
    const { frames, judges } = await play({
      options: { judgeRuleset: 'beatoraja', startAtSeconds: 3.5, practice: { ...range, startGauge: 20, loop: true } },
      script: [escapeAt(2800)],
    });
    expect(frames.generations).toHaveLength(2);
    expect(judgmentsFrom(judges, 0)).toEqual(Array(4).fill('POOR 13'));
  });

  test("a seamless loop leaves the branch's note on the range's first beat to be hit", async () => {
    // The first round starts a bar before the range, at 2 s, so the loop is back at 3 s on the play clock's 3000.
    const { frames, judges, summary } = await play({
      options: { judgeRuleset: 'beatoraja', practice: { ...range, startGauge: 20, loop: true } },
      script: [...tap(3030, '13'), escapeAt(3100)],
    });
    expect(frames.generations?.[1]).toMatch(/generation=2 seconds=3\.0\d* /);
    expect(judgmentsFrom(judges, 3000)).toHaveLength(1);
    expect(summary.poor).toBe(0);
    expect(summary.perfect + summary.great).toBe(1);
  });
});

test('a two-player play skips the notes of the branches on both sides', async () => {
  const { judges, summary } = await play({ options: { battleMode: 'TWO-PLAYER' }, script: [seekTo(1500, 5)] });
  expect(judgmentsFrom(judges, 1500).sort()).toEqual(['POOR 11', 'POOR 11', 'POOR 21', 'POOR 21']);
  expect(summary).toMatchObject({ playedNoteCount: 7, poor: 2 });
  expect(summary.secondPlayer).toMatchObject({ playedNoteCount: 7, poor: 2 });
});

test('AUTO taking the lanes over after a live seek plays no note the seek skipped', async () => {
  const { judges, summary } = await play({
    script: [seekTo(1500, 3.5), command(1510, { kind: 'auto-play', enabled: true })],
  });
  expect(judgmentsFrom(judges, 1500)).toEqual(['PERFECT 13', 'PERFECT 13', 'PERFECT 11', 'PERFECT 11']);
  expect(summary).toMatchObject({ perfect: 4, poor: 0, fullCombo: false });
});

describe('the seeks that judge the chart again from the start', () => {
  test('AUTO play judges the notes of the branch before its target', async () => {
    const { summary } = await play({ driver: 'auto', script: [seekTo(1500, 5)] });
    expect(summary).toMatchObject({ playedNoteCount: 7, perfect: 7, poor: 0, fullCombo: true });
  });

  test('a replay judges them as the play it recorded did', async () => {
    const recorded = await play({ script: [...tap(1000, '11'), ...tap(3000, '13'), ...tap(5000, '11')] });
    const replay = recorded.replay!;
    const { summary } = await play({
      options: {
        replayInputs: replay.inputs,
        replayInputSources: replay.play.inputSources,
        conditionalSelections: replay.chart.conditionalBlocks!.map((block) => block.branch),
      },
      script: [seekTo(1500, 5)],
    });
    expect(recorded.summary).toMatchObject({ playedNoteCount: 7, perfect: 3, poor: 4 });
    expect(summary).toEqual(recorded.summary);
  });
});
