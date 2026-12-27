import { describe, expect, test } from 'vite-plus/test';
import { computeChartFingerprint, resolveChart } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser';
import { manualPlay, type OpeningMeasure } from '@be-music/player-engine';
import { buildNonstopCourseReplay, prepareNonstopCourse } from '@be-music/player-engine/course';
import {
  createCourseReplay,
  resolveChartRulesetFacts,
  type BeMusicCourseReplay,
  type BeMusicReplay,
} from '@be-music/player-engine/replay';
import { TEST_COURSE } from '../test-support/courses.ts';
import { checkNonstopStageCharts, checkUnreachedStageCharts, type StageChartInput } from './stage-charts.ts';

/** Two notes and two objects on channel 17, which a path decides to be FREE ZONEs, pedal notes or 9 KEY notes. */
const CHART = parseBMS(['#BPM 150', '#WAV01 a.wav', '#00111:0101', '#00217:0101'].join('\n'));

/** A course run that never reached its one stage, whose chart the client loaded from `chartPath`. */
function unreachedRun(chartPath: string): BeMusicCourseReplay {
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
  const check = (chartPath: string, flags: Pick<StageChartInput, 'pms' | 'pedal'>) =>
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
});

describe('checkNonstopStageCharts', () => {
  /** Two stages at 240 BPM; the first has a note at its very start. */
  const STAGES = [
    parseBMS(['#BPM 240', '#WAV01 a.wav', '#00011:0101'].join('\n')),
    parseBMS(['#BPM 240', '#WAV01 b.wav', '#00012:01'].join('\n')),
  ];

  async function nonstopRun(openingMeasure: OpeningMeasure): Promise<BeMusicCourseReplay> {
    const prepared = prepareNonstopCourse(
      STAGES.map((chart) => ({ chart, chartPath: 'song.bms' })),
      { constraints: [], connections: ['cut'], openingMeasure },
    );
    if (!prepared.ok) throw new Error(prepared.reason);
    const { course } = prepared;
    let replay: BeMusicReplay | undefined;
    await manualPlay(course.chart, {
      writeOutput: () => undefined,
      speed: 16,
      leadInMs: 0,
      audio: false,
      tui: false,
      replayInputs: resolveChart(course.chart).notes.map((note, seq) => ({
        seq,
        timeUs: Math.round(note.seconds * 1_000_000),
        action: 'down',
        channels: [note.channel],
        source: 0,
      })),
      course: { kind: 'nonstop' },
      recordReplay: {},
      onReplayRecorded: (recorded) => {
        replay = recorded;
      },
    });
    return buildNonstopCourseReplay(
      { name: 'Test Nonstop', kind: 'nonstop', constraints: [], trophies: [], release: true },
      course,
      replay!,
    );
  }

  test.each(['lr2', 'OFF'] as const)('rebuilds a run whose first stage was played with %s', async (openingMeasure) => {
    const log = await nonstopRun(openingMeasure);
    const { chart } = log.nonstop!.replay;
    expect(chart.openingMeasureUs).toBe(openingMeasure === 'lr2' ? 1_000_000 : undefined);
    const inputs = STAGES.map((stage, index) => ({ stage: index, chart: stage }));
    const options = { playFingerprint: chart.playFingerprint!, ruleset: 'lr2' as const };
    expect(checkNonstopStageCharts(log, inputs, options)).toEqual({ ok: true });
    // The other choice stitches another chart.
    if (openingMeasure === 'lr2') delete chart.openingMeasureUs;
    else chart.openingMeasureUs = 1_000_000;
    expect(checkNonstopStageCharts(log, inputs, options)).toMatchObject({
      ok: false,
      reason: 'nonstop-chart-mismatch',
    });
  });
});
