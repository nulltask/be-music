import { createEmptyJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { manualPlay } from '../test-support/virtual-player.ts';
import type { RulesetId } from '../ruleset/index.ts';
import { createCourseReplay, createNonstopCourseReplay } from './course.ts';
import type { BeMusicReplay, ReplayCourseStage, ReplayInputEvent } from './format.ts';
import { resolveCourseReplayNativeResult, resolveReplayNativeResult } from './native-result.ts';

/** Eight quarter notes on key 1 at 240 BPM, from 1 s on, the first five hit. */
async function play(judgeRuleset: RulesetId, course?: ReplayCourseStage): Promise<BeMusicReplay> {
  const chart = createEmptyJSON('bms');
  chart.metadata.bpm = 240;
  chart.metadata.rank = { value: 2, unit: 'index' };
  chart.events = Array.from({ length: 8 }, (_, index) => ({
    measure: 1 + Math.floor(index / 4),
    channel: '11',
    position: [index % 4, 4] as const,
    value: '01',
  }));
  const replayInputs = [0, 1, 2, 3, 4].flatMap((index): ReplayInputEvent[] => {
    const timeUs = 1_000_000 + index * 250_000;
    return [
      { timeUs, action: 'down', channels: ['11'], source: 0 },
      { timeUs: timeUs + 40_000, action: 'up', channels: ['11'], source: 0 },
    ];
  });
  let replay: BeMusicReplay | undefined;
  await manualPlay(chart, {
    writeOutput: () => undefined,
    speed: 16,
    leadInMs: 0,
    audio: false,
    tui: false,
    judgeRuleset,
    replayInputs,
    ...(course !== undefined ? { course } : {}),
    recordReplay: {},
    onReplayRecorded: (recorded) => {
      replay = recorded;
    },
  });
  return replay!;
}

function withoutResults<Replay extends { results?: unknown }>(replay: Replay): Replay {
  const { results: _results, ...rest } = replay;
  return rest as Replay;
}

describe('resolveReplayNativeResult', () => {
  test.each(['lr2', 'beatoraja', 'dx', 'plugout'] as const)(
    'is what the play came to under %s, with or without the recorded result',
    async (ruleset) => {
      const replay = await play(ruleset);
      const native = replay.results!.native!;
      expect(resolveReplayNativeResult(replay)).toBe(native);
      const { judge, exScore, maxCombo, gauge } = native;
      expect(judge.pgreat).toBe(5);
      expect(resolveReplayNativeResult(withoutResults(replay))).toMatchObject({
        judge,
        exScore,
        maxCombo,
        gauge: { type: gauge.type, final: expect.closeTo(gauge.final, 6), cleared: gauge.cleared },
      });
    },
  );
});

describe('resolveCourseReplayNativeResult', () => {
  const course = { name: 'Dan', constraints: [], trophies: [] };

  test('is what a course played stage by stage came to, with or without the recorded results', async () => {
    const replay = await play('beatoraja', { kind: 'grade' });
    const recorded = createCourseReplay({
      course: { ...course, kind: 'grade' },
      stages: [{ played: true, replay }],
    });
    const native = recorded.results!.native!;
    expect(resolveCourseReplayNativeResult(recorded)).toBe(native);
    const bare = withoutResults(recorded);
    const { exScore, maxCombo, lamp, noteCount } = native;
    expect(
      resolveCourseReplayNativeResult({ ...bare, stages: [{ played: true, replay: withoutResults(replay) }] }),
    ).toMatchObject({ exScore, maxCombo, lamp, noteCount });
    expect(resolveCourseReplayNativeResult({ ...bare, stages: [] })).toBeUndefined();
  });

  test('is what a NONSTOP run came to', async () => {
    const replay = await play('lr2', { kind: 'nonstop' });
    const recorded = createNonstopCourseReplay({
      course: { ...course, kind: 'nonstop' },
      nonstop: {
        connections: [],
        placement: 'intended',
        stitch: 0,
        replay,
        stages: [{ chart: {}, offsetUs: 0, windowStartUs: 0, rate: 1 }],
        noteStages: replay.chart.notes.map(() => 0),
      },
    });
    const { exScore, maxCombo, lamp, noteCount } = recorded.results!.native!;
    const bare = { ...withoutResults(recorded), nonstop: { ...recorded.nonstop, replay: withoutResults(replay) } };
    expect(resolveCourseReplayNativeResult(bare)).toMatchObject({ exScore, maxCombo, lamp, noteCount });
  });
});
