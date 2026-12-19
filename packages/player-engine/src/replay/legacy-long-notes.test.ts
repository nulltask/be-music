import { parseBMS } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { observePlay } from '../core/characterization/harness.ts';
import { RULESET_IDS, type RulesetId } from '../ruleset/index.ts';
import { createCourseReplay, hasLegacyCourseLongNoteStructure } from './course.ts';
import { parseReplay, serializeReplay, type BeMusicReplay, type ReplayInputEvent } from './format.ts';
import {
  hasLegacyLongNoteStructure,
  hasNativeLongNotes,
  legacyLongNoteMode,
  LONG_NOTE_SEMANTICS,
  withJudgedLongNotes,
} from './legacy-long-notes.ts';
import { resolveRulesetConfig, rulesetChartFactsFromReplay } from './rulesets.ts';
import { simulateReplay } from './simulate.ts';

const chart = (lnMode: number) =>
  parseBMS(
    [
      '#BPM 240',
      '#RANK 2',
      '#TOTAL 100',
      '#LNTYPE 1',
      `#LNMODE ${lnMode}`,
      '#WAV01 a.wav',
      '#00151:01',
      '#00351:01',
      '#00412:01',
    ].join('\n'),
  );

/** A play recorded today, held to 2.4 s of 3 s. */
async function record(lnMode: number, ruleset: RulesetId = 'lr2'): Promise<BeMusicReplay> {
  const run = await observePlay({
    driver: 'manual',
    chart: chart(lnMode),
    options: { judgeRuleset: ruleset },
    script: [
      { atMs: 1000, down: ['11'] },
      { atMs: 2400, up: ['11'] },
      { atMs: 4000, down: ['12'] },
      { atMs: 4050, up: ['12'] },
    ],
  });
  return parseReplay(serializeReplay(run.replay!));
}

/** The same play as an older build wrote it: no marker. */
function legacy(replay: BeMusicReplay): BeMusicReplay {
  const { longNoteSemantics: _marker, ...play } = replay.play;
  return { ...replay, play };
}

const native = (replay: BeMusicReplay, lnMode: 1 | 2 | 3): BeMusicReplay => ({
  ...replay,
  chart: {
    ...replay.chart,
    notes: replay.chart.notes.map((note) => (note.type === 'long' ? { ...note, lnMode } : note)),
  },
});

describe('replays from before a ruleset stopped changing long notes', () => {
  test('a replay recorded today says so', async () => {
    const replay = await record(2);
    expect(replay.play.longNoteSemantics).toBe(LONG_NOTE_SEMANTICS);
    expect(hasNativeLongNotes(replay)).toBe(true);
    expect(hasNativeLongNotes(legacy(replay))).toBe(false);
  });

  test('legacyLongNoteMode is the conversion each ruleset made, and is idempotent', () => {
    const table = Object.fromEntries(
      RULESET_IDS.map((ruleset) => [ruleset, ([1, 2, 3, 4] as const).map((mode) => legacyLongNoteMode(ruleset, mode))]),
    );
    expect(table).toEqual({ lr2: [1, 1, 1, 1], beatoraja: [1, 2, 3, 4], ____: [2, 2, 3, 3], plugout: [2, 2, 3, 3] });
    for (const ruleset of RULESET_IDS) {
      for (const mode of [1, 2, 3, 4] as const) {
        const once = legacyLongNoteMode(ruleset, mode);
        expect(legacyLongNoteMode(ruleset, once)).toBe(once);
      }
    }
  });

  test.each([
    ['lr2', 2, 1],
    ['lr2', 3, 1],
    ['____', 1, 2],
    ['plugout', 1, 2],
    ['____', 4, 3],
  ] as const)('%s judges an old replay of mode %i as the mode %i it played', async (ruleset, recorded, played) => {
    const replay = await record(recorded);
    const before = structuredClone(replay);
    const old = simulateReplay(legacy(replay), { ruleset });
    const expected = simulateReplay(native(replay, played), { ruleset });
    expect(old.judge).toEqual(expected.judge);
    expect(old.gauge).toEqual(expected.gauge);
    expect(old.noteCount).toBe(expected.noteCount);
    expect(resolveRulesetConfig(legacy(replay), ruleset).noteCount).toBe(expected.noteCount);
    // Judged by today's rules it is another play, and the recorded file is left as it was.
    expect(simulateReplay(replay, { ruleset }).judge).not.toEqual(old.judge);
    expect(replay).toEqual(before);
    expect(hasLegacyLongNoteStructure(legacy(replay), ruleset)).toBe(true);
    expect(hasLegacyLongNoteStructure(replay, ruleset)).toBe(false);
  });

  test('a replay whose notes the ruleset never changed is the same object', async () => {
    const replay = legacy(await record(1));
    expect(withJudgedLongNotes(replay, 'lr2')).toBe(replay);
    expect(withJudgedLongNotes(replay, 'beatoraja')).toBe(replay);
    expect(hasLegacyLongNoteStructure(replay, 'lr2')).toBe(false);
  });

  test.each([
    ['lr2', 3, 1],
    ['____', 1, 2],
  ] as const)('%s plays an old replay of mode %i back as it was', async (ruleset, recorded, played) => {
    const replay = await record(recorded, ruleset);
    const inputs: ReplayInputEvent[] = replay.inputs;
    const playback = await observePlay({
      driver: 'manual',
      chart: chart(recorded),
      options: {
        judgeRuleset: ruleset,
        legacyLongNotes: ruleset,
        replayInputs: inputs,
        replayInputSources: replay.play.inputSources,
      },
    });
    const judged = simulateReplay(native(replay, played), { ruleset });
    const { perfect, great, good, bad, poor } = playback.summary!;
    expect([perfect, great, good, bad, poor]).toEqual([
      judged.judge.pgreat,
      judged.judge.great,
      judged.judge.good,
      judged.judge.bad,
      judged.judge.poor,
    ]);
  });
});

test('hasLegacyCourseLongNoteStructure reads the stages played and the facts of those never reached', async () => {
  const [ln, cn, plain] = [await record(1), await record(2), await record(1)];
  plain.chart.notes = plain.chart.notes.filter((note) => note.type !== 'long');
  const course = { name: 'Dan', kind: 'grade' as const, constraints: [], trophies: [] };
  const changed = (played: BeMusicReplay, unreached: BeMusicReplay) => {
    const log = createCourseReplay({
      course,
      stages: [
        { played: true, replay: played },
        { played: false, facts: rulesetChartFactsFromReplay(unreached) },
      ],
    });
    return RULESET_IDS.filter((ruleset) => hasLegacyCourseLongNoteStructure(log, ruleset));
  };
  expect(changed(legacy(ln), plain)).toEqual(['____', 'plugout']);
  expect(changed(legacy(plain), ln)).toEqual(['____', 'plugout']);
  expect(changed(legacy(plain), cn)).toEqual(['lr2']);
  expect(changed(legacy(plain), plain)).toEqual([]);
  expect(changed(ln, cn)).toEqual([]);
});
