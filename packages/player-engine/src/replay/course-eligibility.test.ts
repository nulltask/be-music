import { createReplayRules } from './rules.ts';
import { describe, expect, test } from 'vite-plus/test';
import type { RulesetChartFacts } from '../ruleset/facts.ts';
import type { ReplayCourseStageEntry, NonstopCourseReplay, StagedCourseReplay } from './course.ts';
import { checkCourseReplayEligibility } from './course-eligibility.ts';
import { computeCourseReplayFingerprint } from './course-fingerprint.ts';
import type { BeMusicReplay } from './format.ts';

const FACTS: RulesetChartFacts = {
  sourceFormat: 'bms',
  laneMode: '7 KEY SP',
  lnMode: 1,
  judgeRank: {},
  notes: { normal: 4, long: { 1: 0, 2: 0, 3: 0, 4: 0 } },
};

function stage(fingerprint: string, play: Partial<BeMusicReplay['play']> = {}): ReplayCourseStageEntry {
  return {
    played: true,
    replay: {
      format: 'be-music-replay',
      version: '0.0.0',
      clock: { unit: 'us', origin: 'chart-zero' },
      chart: {
        sourceFormat: 'bms',
        laneMode: '7 KEY SP',
        lnMode: 1,
        judgeRank: {},
        notes: [],
        chartFingerprint: fingerprint,
        playFingerprint: `${fingerprint}-play`,
      },
      inputs: [],
      play: {
        mode: 'manual',
        autoScratch: { p1: false, p2: false },
        rules: createReplayRules('lr2'),
        end: { reason: 'complete' },
        gauge: { p1: 'GROOVE' },
        course: { kind: 'grade' },
        ...play,
        inputSources: play.inputSources ?? [],
      },
    },
  };
}

function unreached(chartFingerprint?: string): ReplayCourseStageEntry {
  return { played: false, facts: FACTS, ...(chartFingerprint !== undefined ? { chartFingerprint } : {}) };
}

function courseLog(stages: ReplayCourseStageEntry[]): StagedCourseReplay {
  return {
    format: 'be-music-course-replay',
    version: '0.0.0',
    course: { name: 'Dan', kind: 'grade', constraints: [], trophies: [] },
    stages,
  };
}

describe('checkCourseReplayEligibility', () => {
  test('accepts a manual run with its stage fingerprints and the assists of every stage', () => {
    const log = courseLog([
      stage('bmfp0:a', { autoScratch: { p1: true, p2: true } }),
      stage('bmfp0:b', { autoScratch: { p1: true, p2: true }, judgeWindowOverrideMs: 200 }),
      unreached('bmfp0:c'),
    ]);
    expect(checkCourseReplayEligibility(log)).toEqual({
      eligible: true,
      courseFingerprint: computeCourseReplayFingerprint(log),
      stages: [
        { chartFingerprint: 'bmfp0:a', playFingerprint: 'bmfp0:a-play' },
        { chartFingerprint: 'bmfp0:b', playFingerprint: 'bmfp0:b-play' },
      ],
      assistFlags: ['auto-scratch', 'judge-window-override'],
      assistClass: 'assist',
      // Neither LR2 nor beatoraja saves an assisted course run.
      unranked: 'assist',
    });
  });

  test('rejects auto play, naming the stage', () => {
    expect(checkCourseReplayEligibility(courseLog([stage('bmfp0:a'), stage('bmfp0:b', { mode: 'auto' })]))).toEqual({
      eligible: false,
      reason: 'auto-play',
      stage: 1,
    });
  });

  test('accepts a run of a course that is not released (beatoraja release: false, a drawn random course), unranked', () => {
    const log = courseLog([stage('bmfp0:a'), stage('bmfp0:b')]);
    log.course.release = false;
    expect(checkCourseReplayEligibility(log)).toMatchObject({ eligible: true, unranked: 'unreleased' });
  });

  test('accepts a run with a stage played at another tempo, unranked', () => {
    const slowed = checkCourseReplayEligibility(courseLog([stage('bmfp0:a', { tempo: 0.9 }), stage('bmfp0:b')]));
    expect(slowed).toMatchObject({ eligible: true, unranked: 'tempo' });
    expect(checkCourseReplayEligibility(courseLog([stage('bmfp0:a'), stage('bmfp0:b')]))).not.toHaveProperty(
      'unranked',
    );
  });

  test('accepts a course with a stage given up, on its last played stage or before it', () => {
    const givenUp = courseLog([
      stage('bmfp0:a'),
      stage('bmfp0:b', { end: { reason: 'quit', timeUs: 1_000_000 } }),
      unreached('bmfp0:c'),
    ]);
    expect(checkCourseReplayEligibility(givenUp)).toMatchObject({ eligible: true });
    // LR2's course gauges go on past a stage given up.
    const wentOn = courseLog([stage('bmfp0:a', { end: { reason: 'quit', timeUs: 1_000_000 } }), stage('bmfp0:b')]);
    expect(checkCourseReplayEligibility(wentOn)).toMatchObject({ eligible: true });
    expect(checkCourseReplayEligibility(wentOn)).not.toHaveProperty('unranked');
  });

  test('needs every stage chart fingerprint, unreached stages included', () => {
    expect(checkCourseReplayEligibility(courseLog([stage('bmfp0:a'), unreached()]))).toEqual({
      eligible: false,
      reason: 'missing-fingerprint',
      stage: 1,
    });
  });

  test('rejects stages that do not make one run of this course', () => {
    expect(checkCourseReplayEligibility(courseLog([unreached('bmfp0:a'), stage('bmfp0:b')]))).toMatchObject({
      reason: 'not-a-course-run',
      stage: 0,
    });
    expect(
      checkCourseReplayEligibility(courseLog([stage('bmfp0:a'), unreached('bmfp0:b'), stage('bmfp0:c')])),
    ).toMatchObject({ reason: 'not-a-course-run', stage: 2 });
    const single = stage('bmfp0:a');
    if (single.played) delete single.replay.play.course;
    expect(checkCourseReplayEligibility(courseLog([single]))).toMatchObject({ reason: 'not-a-course-run', stage: 0 });
    expect(checkCourseReplayEligibility(courseLog([stage('bmfp0:a', { course: { kind: 'expert' } })]))).toMatchObject({
      reason: 'not-a-course-run',
      stage: 0,
    });
  });

  test('accepts a NONSTOP run on its stitched play, keyed by the stage charts', () => {
    const log = nonstopLog(['bmfp0:a', 'bmfp0:b'], { autoScratch: { p1: true, p2: true } });
    expect(checkCourseReplayEligibility(log)).toEqual({
      eligible: true,
      courseFingerprint: computeCourseReplayFingerprint(log),
      stages: [],
      nonstop: { chartFingerprint: 'bmfp0:stitched', playFingerprint: 'bmfp0:stitched' },
      assistFlags: ['auto-scratch'],
      assistClass: 'light',
      unranked: 'assist',
    });
    // A NONSTOP play given up with ESC is a failed run.
    expect(
      checkCourseReplayEligibility(nonstopLog(['bmfp0:a', 'bmfp0:b'], { end: { reason: 'quit', timeUs: 1_000_000 } })),
    ).toMatchObject({
      eligible: true,
    });
  });

  test('rejects a NONSTOP run played on auto or without fingerprints', () => {
    const stages = () => ['bmfp0:a', 'bmfp0:b'];
    expect(checkCourseReplayEligibility(nonstopLog(stages(), { mode: 'auto' }))).toEqual({
      eligible: false,
      reason: 'auto-play',
    });
    const unnamed = nonstopLog(stages());
    delete unnamed.nonstop.replay.chart.playFingerprint;
    expect(checkCourseReplayEligibility(unnamed)).toEqual({ eligible: false, reason: 'missing-fingerprint' });
    const cut = nonstopLog(stages());
    delete cut.nonstop.stages[1]!.chart.chartFingerprint;
    expect(checkCourseReplayEligibility(cut)).toEqual({ eligible: false, reason: 'missing-fingerprint', stage: 1 });
    const notNonstop = nonstopLog(stages(), { course: { kind: 'grade' } });
    expect(checkCourseReplayEligibility(notNonstop)).toEqual({ eligible: false, reason: 'not-a-course-run' });
  });
});

/** A NONSTOP run of the charts `chartFingerprints` name, with its stitched play. */
function nonstopLog(
  chartFingerprints: readonly string[],
  play: Partial<BeMusicReplay['play']> = {},
): NonstopCourseReplay {
  const stitched = stage('bmfp0:stitched', { course: { kind: 'nonstop' }, ...play });
  if (!stitched.played) throw new Error('unreachable');
  stitched.replay.chart.playFingerprint = 'bmfp0:stitched';
  const { stages: _stages, ...file } = courseLog([]);
  return {
    ...file,
    course: { ...file.course, kind: 'nonstop' },
    nonstop: {
      connections: [],
      placement: 'intended',
      stitch: 0,
      replay: stitched.replay,
      stages: chartFingerprints.map((chartFingerprint, index) => ({
        chart: { chartFingerprint },
        offsetUs: index * 1_000_000,
        windowStartUs: index * 1_000_000,
        rate: 1,
      })),
      noteStages: [],
    },
  };
}

test('an affected stage makes the whole course unranked', () => {
  const entry = stage('bmfp0:zero', { bmsonTotalMode: 'spec' });
  if (!entry.played) throw new Error('expected played stage');
  entry.replay.chart.sourceFormat = 'bmson';
  entry.replay.chart.total = { value: 0, unit: 'percent' };
  const log = courseLog([stage('bmfp0:normal'), entry]);
  expect(checkCourseReplayEligibility(log)).toMatchObject({ eligible: true, unranked: 'bmson-total' });
  entry.replay.chart.total = { value: 100, unit: 'percent' };
  expect(checkCourseReplayEligibility(log)).not.toHaveProperty('unranked');
});

test('NONSTOP ranking follows only its stitched TOTAL policy', () => {
  const log = nonstopLog(['bmfp0:a', 'bmfp0:b'], { bmsonTotalMode: 'spec' });
  const replay = log.nonstop!.replay;
  replay.chart.sourceFormat = 'bmson';
  replay.chart.total = { value: 0, unit: 'percent' };
  expect(checkCourseReplayEligibility(log)).toMatchObject({ eligible: true, unranked: 'bmson-total' });
  replay.chart.total = { value: 0, unit: 'absolute' };
  expect(checkCourseReplayEligibility(log)).not.toHaveProperty('unranked');
});
