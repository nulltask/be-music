import { listCoursePlays } from './course-plays.ts';
import { parseBMS } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { observePlay, tap } from '../core/characterization/harness.ts';
import type { PlayerOptions } from '../core/engine-types.ts';
import { CourseRun, type CourseDefinition } from '../course/index.ts';
import type { RulesetId } from '../ruleset/index.ts';
import { parseCourseReplay, serializeCourseReplay, simulateCourseReplay, type ReplayCourseResult } from './course.ts';

// 240 BPM: a key-1 note every 500 ms from 1 s.
const NOTES_MS = [1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500];
const STAGE = parseBMS(
  ['#PLAYER 1', '#BPM 240', '#RANK 2', '#TOTAL 300', '#WAV01 a.wav', ...[1, 2, 3, 4].map((m) => `#00${m}11:0101`)].join(
    '\n',
  ),
);

/** Plays a grade course, missing the first `missed[i]` notes of stage i, and judges the course replay again. */
async function playCourse(judgeRuleset: RulesetId, options: PlayerOptions, missed: readonly number[]) {
  const definition: CourseDefinition = {
    name: 'Course',
    kind: 'grade',
    stages: missed.map((_, index) => ({ md5: String(index + 1).repeat(32) })),
    constraints: ['gauge_lr2'],
    trophies: [],
    release: true,
    source: { format: 'beatoraja-json' },
  };
  const run = new CourseRun(
    definition,
    missed.map((_, index) => ({ chart: STAGE, chartPath: `stage${index}.bms` })),
  );
  for (const count of missed) {
    const { replay } = await observePlay({
      driver: 'manual',
      chart: STAGE,
      script: NOTES_MS.slice(count).flatMap((atMs) => tap(atMs, '11', 40)),
      options: { ...options, judgeRuleset, laneModeExtension: '.bms', course: run.nextStage()!.course },
      audio: false,
    });
    run.recordStage(replay!);
  }
  const log = parseCourseReplay(serializeCourseReplay(run.buildReplay()!));
  return { log, simulated: simulateCourseReplay(log, { ruleset: judgeRuleset }) };
}

const readGauges = ({ lamp, gauge, stages }: ReplayCourseResult) => ({
  lamp,
  gauge,
  stages: stages.map((stage) => stage.gauge),
});

describe('a course on gauge auto-shift judged again', () => {
  test.each([
    ['beatoraja', 'BEST_CLEAR'],
    ['beatoraja', 'SELECT_TO_UNDER'],
    ['lr2', 'BEST_CLEAR'],
    ['lr2', 'SELECT_TO_UNDER'],
  ] as const)('carries every gauge of the ladder from stage to stage: %s, %s', async (ruleset, gaugeAutoShift) => {
    const { log, simulated } = await playCourse(ruleset, { gauge: 'HARD', gaugeAutoShift }, [4, 5, 0]);
    expect(readGauges(simulated)).toEqual(readGauges(log.results!.native!));
    // Each stage starts from the gauges the stage before it left, as the replay recorded them.
    for (const [index, stage] of listCoursePlays(log).slice(1).entries()) {
      const carryIn = stage.play.course!.carryIn!;
      expect(simulated.stages[index]!.gauge).toMatchObject({ final: carryIn.gauge, values: carryIn.gauges });
    }
  });

  test('ends on the harder class gauge that survived', async () => {
    const { simulated } = await playCourse('beatoraja', { gauge: 'HARD', gaugeAutoShift: 'BEST_CLEAR' }, [4, 7]);
    expect(simulated).toMatchObject({ lamp: 'HARD', gauge: { type: 'EXCLASS', cleared: true } });
  });
});
