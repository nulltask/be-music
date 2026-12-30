import { describe, expect, test } from 'vite-plus/test';
import { computeChartFingerprint, computePlayFingerprint } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser';
import type { BeMusicJSON } from '@be-music/chart-source';
import { manualPlay } from '@be-music/player-engine';
import { buildNonstopCourseReplay, prepareNonstopCourse } from '@be-music/player-engine/course';
import {
  createCourseReplay,
  resolveChartRulesetFacts,
  type BeMusicReplay,
  type NonstopCourseReplay,
  type StagedCourseReplay,
} from '@be-music/player-engine/replay';
import { TEST_COURSE } from '../test-support/courses.ts';
import { checkNonstopStageCharts, checkUnreachedStageCharts, type StageChartInput } from './stage-charts.ts';

/** Two notes and two objects on channel 17, which a path decides to be FREE ZONEs, pedal notes or 9 KEY notes. */
const CHART = parseBMS(['#BPM 150', '#WAV01 a.wav', '#00111:0101', '#00217:0101'].join('\n'));

/** A course run that never reached its one stage, whose chart the client loaded from `chartPath`. */
function unreachedRun(chartPath: string): StagedCourseReplay {
  return createCourseReplay({
    course: TEST_COURSE,
    stages: [
      {
        played: false,
        facts: resolveChartRulesetFacts(CHART, { laneModeExtension: chartPath }),
        chartFingerprint: computeChartFingerprint(CHART, { chartPath }),
      },
    ],
  });
}

describe('checkUnreachedStageCharts', () => {
  const check = (chartPath: string, flags: Partial<StageChartInput>) =>
    checkUnreachedStageCharts(unreachedRun(chartPath), [{ stage: 0, chart: CHART, ...flags }]);

  test('rebuilds a stage from what its path says about its lanes', () => {
    expect(check('songs/song.bms', {})).toEqual({ ok: true });
    expect(check('songs/FP/song.bms', { pedal: true })).toEqual({ ok: true });
    expect(check('songs/halfpipe/song.bms', { pedal: true })).toEqual({ ok: true });
    expect(check('songs/song.pms', { pms: true })).toEqual({ ok: true });
    expect(check('songs/FP/song.pms', { pms: true, pedal: true })).toEqual({ ok: true });
  });

  test('refuses a stage sent as another kind of chart than the run names', () => {
    const mismatch = { ok: false, reason: 'stage-chart-fingerprint-mismatch', stage: 0 };
    expect(check('songs/FP/song.bms', {})).toEqual(mismatch);
    expect(check('songs/song.bms', { pedal: true })).toEqual(mismatch);
  });

  test('refuses a chart that the client prepared for play', () => {
    const invalid = { ok: false, reason: 'stage-chart-invalid', stage: 0 };
    const events = CHART.events.map((event) => ({ ...event, prepared: { conditional: { block: 0, branch: 0 } } }));
    expect(check('songs/song.bms', { chart: { ...CHART, prepared: { channel26Role: 'pedal' } } })).toEqual(invalid);
    expect(check('songs/song.bms', { chart: { ...CHART, events } })).toEqual(invalid);
  });
});

describe('checkNonstopStageCharts', () => {
  const stage = (...lines: string[]) => parseBMS(['#BPM 240', '#WAV01 a.wav', '#00111:01', ...lines].join('\n'));

  /** A NONSTOP run of `charts`, played without a press, and the play fingerprint of the stitched chart. */
  async function playNonstop(
    charts: readonly BeMusicJSON[],
  ): Promise<{ run: NonstopCourseReplay; playFingerprint: string }> {
    const prepared = prepareNonstopCourse(
      charts.map((chart) => ({ chart })),
      { constraints: [], connections: charts.slice(1).map(() => 'cut' as const) },
    );
    if (!prepared.ok) throw new Error(prepared.reason);
    const { course } = prepared;
    let recorded: BeMusicReplay | undefined;
    await manualPlay(course.chart, {
      writeOutput: () => undefined,
      speed: 16,
      leadInMs: 0,
      audio: false,
      tui: false,
      replayInputs: [],
      course: { kind: 'nonstop' },
      stageRanks: course.map.stageRanks,
      recordReplay: {},
      onReplayRecorded: (replay) => (recorded = replay),
    });
    return {
      run: buildNonstopCourseReplay(
        { name: 'Nonstop', kind: 'nonstop', constraints: [], trophies: [], release: true },
        course,
        recorded!,
      ),
      playFingerprint: computePlayFingerprint(course.chart, { chartPath: undefined }),
    };
  }

  test.each([
    ['notes', stage()],
    ['a mine', stage('#002D1:0A')],
    ['a potion', stage('#002F1:0A')],
    ['a mine and a potion', stage('#002D1:0A', '#002F2:0A')],
  ])('accepts a run through a stage with %s', async (_name, chart) => {
    const charts = [chart, stage()];
    const { run, playFingerprint } = await playNonstop(charts);
    const inputs = charts.map((json, index) => ({ stage: index, chart: json }));
    expect(checkNonstopStageCharts(run, inputs, playFingerprint)).toEqual({ ok: true, verification: 'L5' });
  });

  test('refuses a run without a potion of its stage, or with one that refills more', async () => {
    const charts = [stage('#002F1:0A'), stage()];
    const { run, playFingerprint } = await playNonstop(charts);
    const inputs = charts.map((json, index) => ({ stage: index, chart: json }));
    const check = (edit: (run: NonstopCourseReplay) => void) => {
      const edited = structuredClone(run);
      edit(edited);
      return checkNonstopStageCharts(edited, inputs, playFingerprint);
    };
    const at = run.nonstop.replay.chart.notes.findIndex(({ type }) => type === 'potion');
    const mismatch = { ok: false, reason: 'replay-chart-mismatch' };
    expect(check(({ nonstop }) => (nonstop.replay.chart.notes[at]!.recovery = 100))).toEqual(mismatch);
    expect(
      check(({ nonstop }) => {
        nonstop.replay.chart.notes.splice(at, 1);
        nonstop.noteStages.splice(at, 1);
      }),
    ).toEqual(mismatch);
  });
});
