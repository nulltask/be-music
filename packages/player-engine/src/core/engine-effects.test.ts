import { expect, test, vi } from 'vite-plus/test';
import { createJudgeEffectHandler } from './engine-effects.ts';
import type { JudgeTimingAutoAdjust } from './judge-timing.ts';

function setup(mode: JudgeTimingAutoAdjust = 'BEATORAJA', audioSession?: { playGuideSound?: (sound: string) => void }) {
  const recordOptionChange = vi.fn();
  const pushCommand = vi.fn();
  const publishJudgeCombo = vi.fn();
  const timing = { mode, value: 500, currentSeconds: () => 2 };
  const effect = createJudgeEffectHandler({
    judgeTiming: timing,
    uiEnabled: true,
    writeOutput() {},
    wavResources: {},
    idBase: 36,
    audioSession: audioSession as never,
    playbackStateLogger: {} as never,
    playbackEventTracer: {} as never,
    uiSignals: { pushCommand } as never,
    activeStateSignals: { publishJudgeCombo } as never,
    replayRecorder: { recordOptionChange } as never,
    publishUIFrame() {},
    beatAtSeconds: () => 0,
  });
  return {
    timing,
    effect,
    settleJudgeTiming: () => effect.settleJudgeTiming(),
    recordOptionChange,
    pushCommand,
    publishJudgeCombo,
  };
}

test('records every accepted calibration before publishing it, including several hits in one frame', () => {
  const play = setup();
  play.timing.value = 100;
  play.effect({ kind: 'judge-combo', seconds: 1.9, judge: 'GOOD', combo: 1, channel: '16', signedDeltaMs: 150 });
  play.effect({ kind: 'judge-combo', seconds: 1.95, judge: 'GREAT', combo: 2, channel: '11', signedDeltaMs: -45 });
  expect(play.recordOptionChange.mock.calls).toEqual([
    [2, { judgeTimingMs: 105 }],
    [2, { judgeTimingMs: 104 }],
  ]);
  expect(play.pushCommand.mock.calls).toEqual([
    [{ kind: 'judge-timing', value: 105 }],
    [{ kind: 'judge-timing', value: 104 }],
  ]);
  expect(play.timing.value).toBe(104);
  expect(play.publishJudgeCombo).toHaveBeenCalledTimes(2);
  // A later manual adjustment is the next sample's base; the half millisecond left over still counts.
  play.timing.value = -10;
  play.effect({ kind: 'judge-combo', seconds: 2, judge: 'PERFECT', combo: 3, signedDeltaMs: 45 });
  expect(play.timing.value).toBe(-9);
});

test('disabled calibration and judgments without samples publish normally without option changes', () => {
  const disabled = setup('OFF');
  disabled.effect({ kind: 'judge-combo', seconds: 2, judge: 'GREAT', combo: 1, signedDeltaMs: 90 });
  const auto = setup();
  auto.effect({ kind: 'judge-combo', judge: 'PERFECT', combo: 1 });
  auto.effect({ kind: 'judge-combo', seconds: 2, judge: 'BAD', combo: 0, signedDeltaMs: 100 });
  expect(disabled.recordOptionChange).not.toHaveBeenCalled();
  expect(auto.recordOptionChange).not.toHaveBeenCalled();
  expect(auto.publishJudgeCombo).toHaveBeenCalledTimes(2);
});

test('LR2 steps 1 ms once a pass ends with more than nine sampled hits, and records the step', () => {
  const play = setup('LR2-ON');
  play.timing.value = 0;
  const hit = (judge: string, signedDeltaMs: number, longNote = false) =>
    play.effect({ kind: 'judge-combo', seconds: 1, judge, combo: 1, channel: '11', signedDeltaMs, longNote });
  for (let index = 0; index < 9; index += 1) hit(index % 2 === 0 ? 'GOOD' : 'BAD', 30);
  // Long notes, misses and empty POORs are not sampled, nor is a hit without an offset.
  hit('PERFECT', 50, true);
  hit('POOR', 200);
  play.effect({ kind: 'judge-combo', judge: 'POOR', combo: 0 });
  play.settleJudgeTiming();
  expect(play.timing.value).toBe(0);
  // Every hit of the pass counts before the step: the tenth and the eleventh are in one window.
  hit('GREAT', -500);
  hit('PERFECT', -1);
  expect(play.timing.value).toBe(0);
  play.settleJudgeTiming();
  expect(play.timing.value).toBe(-1);
  expect(play.recordOptionChange.mock.calls).toEqual([[2, { judgeTimingMs: -1 }]]);
  expect(play.pushCommand.mock.calls).toEqual([[{ kind: 'judge-timing', value: -1 }]]);
  // The window starts over after a step.
  for (let index = 0; index < 9; index += 1) hit('PERFECT', 5);
  play.settleJudgeTiming();
  expect(play.timing.value).toBe(-1);
  hit('PERFECT', 5);
  play.settleJudgeTiming();
  expect(play.timing.value).toBe(0);
});

test('LR2 SILENT adjusts as ON does, and OFF and beatoraja take no LR2 step', () => {
  const silent = setup('LR2-SILENT');
  for (let index = 0; index < 10; index += 1)
    silent.effect({ kind: 'judge-combo', seconds: 1, judge: 'GREAT', combo: 1, signedDeltaMs: 20 });
  silent.settleJudgeTiming();
  expect(silent.timing.value).toBe(501);
  for (const mode of ['OFF', 'BEATORAJA'] as const) {
    const play = setup(mode);
    for (let index = 0; index < 10; index += 1)
      play.effect({ kind: 'judge-combo', seconds: 1, judge: 'BAD', combo: 0, signedDeltaMs: 20 });
    play.settleJudgeTiming();
    expect(play.timing.value).toBe(500);
  }
});

test('each judgment plays its guide sound through an audio session that has them', () => {
  const playGuideSound = vi.fn();
  const play = setup('OFF', { playGuideSound });
  play.effect({ kind: 'judge-combo', seconds: 1, judge: 'PERFECT', combo: 1, channel: '11', signedDeltaMs: 0 });
  play.effect({ kind: 'judge-combo', seconds: 2, judge: 'BAD', combo: 0, channel: '11', signedDeltaMs: 200 });
  // A missed note, then an empty POOR, then the POOR that only sums up what a stopped play left.
  play.effect({ kind: 'judge-combo', seconds: 3, judge: 'POOR', combo: 0, channel: '12', signedDeltaMs: 300 });
  play.effect({ kind: 'judge-combo', judge: 'POOR', combo: 0, poor: 'empty' });
  play.effect({ kind: 'judge-combo', judge: 'POOR', combo: 0, poor: 'remaining' });
  play.effect({ kind: 'judge-combo', judge: 'READY', combo: 0 });
  expect(playGuideSound.mock.calls.map(([sound]) => sound)).toEqual(['PG', 'BD', 'PR', 'MS']);
  // A session without guide sounds is left alone.
  const silent = setup('OFF', {});
  expect(() => silent.effect({ kind: 'judge-combo', judge: 'GREAT', combo: 1 })).not.toThrow();
});

test('an empty POOR is published with the lane pressed and what it is, a missed note without', () => {
  const play = setup('OFF');
  play.effect({
    kind: 'judge-combo',
    judge: 'POOR',
    combo: 4,
    channel: '21',
    poor: 'empty',
    emptyPoorDeltaMs: -300,
  });
  play.effect({ kind: 'judge-combo', seconds: 3, judge: 'POOR', combo: 0, channel: '12', signedDeltaMs: 300 });
  expect(play.publishJudgeCombo.mock.calls).toEqual([
    ['POOR', 4, '21', undefined, undefined, 'empty', -300, undefined],
    ['POOR', 0, '12', undefined, 300, undefined, undefined, undefined],
  ]);
  play.effect({
    kind: 'judge-combo',
    judge: 'BAD',
    combo: 0,
    channel: '12',
    signedDeltaMs: -150,
    keepsNote: true,
  });
  expect(play.publishJudgeCombo.mock.calls.at(-1)).toEqual([
    'BAD',
    0,
    '12',
    undefined,
    -150,
    undefined,
    undefined,
    true,
  ]);
});
