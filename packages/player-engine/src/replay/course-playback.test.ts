import { createReplayRules } from './rules.ts';
import type { ReplayNonstopRun } from './nonstop.ts';
import { describe, expect, test } from 'vite-plus/test';
import type { ReplayCourseStageEntry, StagedCourseReplay } from './course.ts';
import {
  listCourseReplayStageCharts,
  matchesCourseReplayStageChart,
  planCourseReplayPlayback,
  type CourseReplayStageChart,
} from './course-playback.ts';
import type { BeMusicReplay } from './format.ts';
import type { RulesetChartFacts } from '../ruleset/facts.ts';

/** A played stage: only what the course replay helpers read of its replay. */
function played(
  chart: Partial<BeMusicReplay['chart']>,
  options: { final?: number; givenUp?: boolean; results?: boolean } = {},
): ReplayCourseStageEntry {
  const replay = {
    chart,
    play: {
      rules: createReplayRules('lr2'),
      end: options.givenUp === true ? { reason: 'quit', timeUs: 1_000_000 } : { reason: 'complete' },
    },
    ...(options.results === false
      ? {}
      : {
          results: {
            native: {
              ruleset: 'be-music/native',
              gauge: { type: 'GRADE', final: options.final ?? 80, cleared: (options.final ?? 80) > 0 },
            },
          },
        }),
  } as unknown as BeMusicReplay;
  return { played: true, replay };
}

function unplayed(keys: { sha256?: string; md5?: string; chartFingerprint?: string }): ReplayCourseStageEntry {
  return { played: false, ...keys, facts: {} as RulesetChartFacts };
}

function courseLog(stages: ReplayCourseStageEntry[]): Pick<StagedCourseReplay, 'stages'> {
  return { stages };
}

describe('listCourseReplayStageCharts', () => {
  test('names a played stage by its replay and an unreached one by its hashes', () => {
    const log = courseLog([
      played({ title: 'One', artist: 'A', sha256: 'AA11', md5: 'BB22', chartFingerprint: 'bmfp0:1' }),
      unplayed({ md5: 'cc33' }),
    ]);
    expect(listCourseReplayStageCharts(log)).toEqual([
      { index: 0, played: true, title: 'One', artist: 'A', sha256: 'aa11', md5: 'bb22', chartFingerprint: 'bmfp0:1' },
      { index: 1, played: false, md5: 'cc33' },
    ]);
  });

  test('names every stage of a NONSTOP run by the run, reached or not', () => {
    const nonstop = {
      replay: { inputs: [], chart: { notes: [] }, play: { end: { reason: 'quit', timeUs: 1_500_000 } } },
      stages: [
        { chart: { title: 'One', sha256: 'AA11' }, windowStartUs: 0 },
        { chart: { title: 'Two', artist: 'B', md5: 'BB22' }, windowStartUs: 1_000_000 },
        { chart: { title: 'Three', chartFingerprint: 'bmfp0:3' }, windowStartUs: 2_000_000 },
      ],
    } as unknown as ReplayNonstopRun;
    expect(listCourseReplayStageCharts({ nonstop })).toEqual([
      { index: 0, played: true, title: 'One', sha256: 'aa11' },
      { index: 1, played: true, title: 'Two', artist: 'B', md5: 'bb22' },
      { index: 2, played: false, title: 'Three', chartFingerprint: 'bmfp0:3' },
    ]);
  });
});

describe('matchesCourseReplayStageChart', () => {
  const stage = (keys: Partial<CourseReplayStageChart>): CourseReplayStageChart => ({
    index: 0,
    played: true,
    ...keys,
  });

  test('prefers SHA-256, then MD5, then the chart fingerprint', () => {
    expect(matchesCourseReplayStageChart(stage({ sha256: 'aa', md5: 'bb' }), { sha256: 'AA', md5: 'xx' })).toBe(true);
    // A stage that names a SHA-256 is not matched by its MD5 alone.
    expect(matchesCourseReplayStageChart(stage({ sha256: 'aa', md5: 'bb' }), { md5: 'bb' })).toBe(false);
    expect(matchesCourseReplayStageChart(stage({ md5: 'bb' }), { sha256: 'zz', md5: 'BB' })).toBe(true);
    expect(matchesCourseReplayStageChart(stage({ chartFingerprint: 'bmfp0:x' }), { chartFingerprint: 'bmfp0:x' })).toBe(
      true,
    );
  });

  test('a stage that names no chart matches nothing', () => {
    expect(matchesCourseReplayStageChart(stage({}), { sha256: 'aa', md5: 'bb', chartFingerprint: 'bmfp0:x' })).toBe(
      false,
    );
  });
});

describe('planCourseReplayPlayback', () => {
  const goesOn = (stages: ReplayCourseStageEntry[]) =>
    planCourseReplayPlayback(courseLog(stages)).map((stage) => [stage.index, stage.goesOn]);

  test('plays every stage of the run in order and ends after the last one played', () => {
    expect(goesOn([played({}), played({}), played({})])).toEqual([
      [0, true],
      [1, true],
      [2, false],
    ]);
    expect(goesOn([played({}), played({}), unplayed({ md5: 'x' })])).toEqual([
      [0, true],
      [1, false],
    ]);
    expect(goesOn([unplayed({ md5: 'x' })])).toEqual([]);
  });

  test("goes on past a stage given up where the run did, as LR2's course gauges go on", () => {
    expect(goesOn([played({}), played({}, { givenUp: true }), played({})])).toEqual([
      [0, true],
      [1, true],
      [2, false],
    ]);
    expect(goesOn([played({}), played({}, { givenUp: true }), unplayed({ md5: 'x' })])).toEqual([
      [0, true],
      [1, false],
    ]);
  });

  test('does not ask the results, a cache a file may do without or get wrong', () => {
    for (const cached of [{ results: false }, { final: 0 }] as const)
      expect(goesOn([played({}, cached), played({})])).toEqual([
        [0, true],
        [1, false],
      ]);
  });
});
