import { describe, expect, test } from 'vite-plus/test';
import { computeChartFingerprint } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser';
import { createCourseReplay, resolveChartRulesetFacts, type BeMusicCourseReplay } from '@be-music/player-engine/replay';
import { TEST_COURSE } from '../test-support/courses.ts';
import { checkUnreachedStageCharts, type StageChartInput } from './stage-charts.ts';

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
