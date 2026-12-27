import { parseChart } from '@be-music/chart-parser/core';
import { expect, test } from 'vite-plus/test';
import { parseReplay, serializeReplay } from '../../replay/format.ts';
import { simulateReplay } from '../../replay/simulate.ts';
import { command, observePlay, tap } from './harness.ts';

test('waits past the chart end and replays the observed reversal and exit', async () => {
  const chart = parseChart('#BPM 120\n#BPM01 -120\n#00008:0001\n#00011:0001\n#00112:01', 'bms');
  const options = { judgeRuleset: 'lr2', gauge: 'lr2:GROOVE' } as const;
  const live = await observePlay({
    driver: 'manual',
    chart,
    options,
    audio: false,
    script: [...tap(1010, '11'), command(8000, { kind: 'interrupt', reason: 'escape' })],
  });
  expect(live.endedAtMs).toBeGreaterThanOrEqual(8000);
  const replay = parseReplay(serializeReplay(live.replay!));
  expect(replay.chart.reversalTimeUs).toBe(1_000_000);
  expect(replay.chart.reversalActivationUs).toBeGreaterThan(1_000_000);
  expect(replay.play.exitedReversal).toBe(true);
  expect(live.summary?.gauge?.current).toBe(0);
  for (const ruleset of ['lr2', 'beatoraja'] as const) {
    expect(simulateReplay(replay, { ruleset }).gauge.final).toBe(0);
  }
  const playback = await observePlay({
    driver: 'manual',
    chart,
    options: {
      ...options,
      replayInputs: replay.inputs,
      replayReversalActivationUs: replay.chart.reversalActivationUs,
      replayAbortedAtUs: replay.play.abortedAtUs,
      replayExitedReversal: replay.play.exitedReversal,
      replayInputSources: replay.play.inputSources,
    },
    audio: false,
  });
  expect(playback.summary).toEqual(live.summary);
});

test('finishes on a late reversal, bypasses the host hold and replays the recorded end', async () => {
  const chart = parseChart('#BPM 120\n#BPM01 -120\n#00111:01\n#00208:0001', 'bms');
  const live = await observePlay({
    driver: 'manual',
    chart,
    script: [...tap(2000, '11')],
    audio: false,
    options: { holdAfterChart: { signal: new AbortController().signal } },
  });
  const replay = parseReplay(serializeReplay(live.replay!));
  expect(replay.play.completedAtReversal).toBe(true);
  expect(replay.play.aborted).toBeUndefined();
  expect(live.endedAtMs).toBeGreaterThanOrEqual(5000);
  expect(live.endedAtMs).toBeLessThan(5100);
  let finalSeconds = 0;
  const playback = await observePlay({
    onFrame: (frame) => {
      finalSeconds = frame.currentSeconds;
    },
    driver: 'manual',
    chart,
    audio: false,
    options: {
      replayInputs: replay.inputs,
      replayInputSources: replay.play.inputSources,
      replayCompletedAtReversal: replay.play.completedAtReversal,
      replayReversalActivationUs: replay.chart.reversalActivationUs,
      holdAfterChart: { signal: new AbortController().signal },
    },
  });
  expect(playback.summary).toEqual(live.summary);
  expect(finalSeconds * 1e6).toBeCloseTo(replay.chart.reversalActivationUs!, 5);
});

test.each([false, true])('handles the last internal event with a same-tick STOP: %s', async (stop) => {
  // The generated bar 999 line precedes op 8. A STOP at the same time follows it.
  const chart = parseChart('#BPM 120000\n#BPM01 -120\n#99811:01\n#99908:01' + (stop ? '\n#99909:01' : ''), 'bms');
  const play = await observePlay({
    driver: 'manual',
    chart,
    audio: false,
    script: [command(6000, { kind: 'interrupt', reason: 'escape' })],
  });
  expect(play.replay!.play.completedAtReversal === true).toBe(!stop);
  expect(play.replay!.play.aborted === true).toBe(stop);
});

test('autoplay includes a decoded BGM tail in the deadline tested at reversal', async () => {
  const chart = parseChart('#BPM 120\n#BPM01 -120\n#WAV01 music.wav\n#00101:01\n#00208:01', 'bms');
  const play = await observePlay({
    driver: 'auto',
    chart,
    audio: false,
    options: { loadAudioSampleDurations: async () => new Map([['01', 5]]) },
    script: [command(9000, { kind: 'interrupt', reason: 'escape' })],
  });
  expect(play.endedAtMs).toBeGreaterThanOrEqual(9000);
  expect(play.replay?.play.completedAtReversal).toBeUndefined();
});

test('the clock equaling the song deadline on activation leaves the stage open', async () => {
  // The tap is at 1 s, so its LR2 song deadline is 3 s. The event at 2.5 s fires on the 3 s audio tick.
  const chart = parseChart('#BPM 120\n#BPM01 -120\n#00011:0001\n#00108:00010000', 'bms');
  const play = await observePlay({
    driver: 'manual',
    chart,
    audio: { clock: true, quantumMs: 1000 },
    script: [command(7000, { kind: 'interrupt', reason: 'escape' })],
  });
  expect(play.replay!.chart.reversalActivationUs).toBe(3_000_000);
  expect(play.replay!.play.exitedReversal).toBe(true);
  expect(play.replay!.play.completedAtReversal).toBeUndefined();
});

test.each([
  [true, 'OFF'],
  [false, 'OFF'],
  [true, 'REMOVE'],
  [false, 'REMOVE'],
] as const)('selected branch determines whether the LR2 reversal fires (%s, %s)', async (reverse, scrollModifier) => {
  const { resolvePlayChart } = await import('../play-chart.ts');
  const source = parseChart(
    [
      '#BPM 240',
      '#BPM01 -120',
      '#WAV01 a.wav',
      '#00111:01',
      '#CONDITIONAL 2',
      '#WHEN COMBO>=0',
      reverse ? '#00308:01' : '',
      '#DEFAULT',
      reverse ? '' : '#00308:01',
      '#ENDCONDITIONAL',
      '#00301:01',
      '#00401:01',
      '#00412:01',
    ].join('\n'),
    'bms',
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const live = await observePlay({
    driver: 'manual',
    chart,
    options: { conditionalChart, scrollModifier },
    audio: { writeAheadMs: 250, schedulesAhead: true },
    script: [...tap(1000, '11'), ...tap(4000, '12'), command(8000, { kind: 'interrupt', reason: 'escape' })],
  });
  const replay = parseReplay(serializeReplay(live.replay!));
  expect(replay.chart.reversalTimeUs).toBe(reverse ? 3000000 : undefined);
  expect(live.audio.filter((line) => line.includes(' schedule 01:')).map((line) => line.split(' ').at(-1))).toEqual(
    reverse ? ['@3'] : ['@3', '@4'],
  );
  expect(live.summary?.perfect).toBe(reverse ? 1 : 2);
  const {
    createPlayFingerprintDocument,
    createChartFingerprintDocument,
    matchChartDocumentOutcome,
    conditionalReversalPaths,
  } = await import('@be-music/chart-model');
  const { verifyReplayChart } = await import('../../replay/chart-verification.ts');
  const options = { chartPath: 'chart.bms' };
  const document = createPlayFingerprintDocument(chart, options);
  expect(conditionalReversalPaths(source)?.map((row) => row.reversalTimeUs)).toEqual(
    reverse ? [3000000, null] : [null, 3000000],
  );
  expect(matchChartDocumentOutcome(createChartFingerprintDocument(source, options), document)).toBe('outcome');
  expect(verifyReplayChart(replay, document)).toEqual({
    status: 'unchecked',
    reason: reverse ? 'conditional' : 'timing',
  });
  const forged = structuredClone(replay);
  forged.chart.reversalTimeUs = 100000;
  expect(verifyReplayChart(forged, document)).toMatchObject({ status: 'mismatch', reason: 'reversal' });
  if (reverse) {
    const early = structuredClone(replay);
    early.chart.reversalActivationUs = 2999999;
    expect(verifyReplayChart(early, document)).toMatchObject({ status: 'mismatch', reason: 'reversal' });
  }
  const playback = await observePlay({
    driver: 'manual',
    chart,
    options: {
      conditionalChart,
      scrollModifier,
      conditionalSelections: replay.chart.conditionalBlocks?.map((block) => block.branch),
      replayInputs: replay.inputs,
      replayInputSources: replay.play.inputSources,
      replayReversalActivationUs: replay.chart.reversalActivationUs,
      replayAbortedAtUs: replay.play.abortedAtUs,
      replayExitedReversal: replay.play.exitedReversal,
    },
    audio: false,
  });
  expect(playback.summary).toEqual(live.summary);
  if (reverse) {
    expect(replay.chart.reversalActivationUs).toBeGreaterThan(3000000);
    expect(replay.play.exitedReversal).toBe(true);
  } else expect(replay.chart.reversalActivationUs).toBeUndefined();
  for (const ruleset of ['lr2', 'beatoraja'] as const)
    expect(simulateReplay(replay, { ruleset }).judge.pgreat).toBe(reverse ? 1 : 2);
});

test('AUTO freezes at a negative BPM selected on the decision tick', async () => {
  const { resolvePlayChart } = await import('../play-chart.ts');
  const source = parseChart(
    [
      '#BPM 240',
      '#BPM01 -120',
      '#WAV01 a.wav',
      '#00111:01',
      '#CONDITIONAL 2',
      '#WHEN AUTO==1',
      '#00208:01',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00201:01',
      '#00212:01',
      '#00311:01',
    ].join('\n'),
    'bms',
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const played = await observePlay({
    driver: 'auto',
    chart,
    options: { conditionalChart },
    audio: { writeAheadMs: 250, schedulesAhead: true },
    script: [command(6000, { kind: 'interrupt', reason: 'escape' })],
  });
  expect(played.replay?.chart.reversalTimeUs).toBe(2000000);
  expect(played.summary?.perfect).toBe(1);
  expect(played.audio.filter((line) => line.includes(' schedule ')).map((line) => line.split(' ')[2])).toEqual([
    '11:01@1+0/1',
    '01:01@2+0/1',
  ]);
});

// The tail is at the reversal itself, a frame before the reversal takes effect: like a note there, it is frozen.
test.each(['lr2', 'beatoraja', 'dx'] as const)(
  'a long note held to the reversal stays open until its release under %s',
  async (judgeRuleset) => {
    const chart = parseChart('#BPM 240\n#BPM01 -120\n#LNTYPE 1\n#00151:01\n#00351:01\n#00308:01', 'bms');
    const release = async (atMs: number) => {
      const { summary, simulated } = await observePlay({
        driver: 'manual',
        chart,
        options: { judgeRuleset },
        script: [...tap(1000, '11', atMs - 1000), command(6000, { kind: 'interrupt', reason: 'escape' })],
      });
      expect(simulated![judgeRuleset]!.judge).toMatchObject({ pgreat: summary!.perfect, bad: summary!.bad });
      return summary;
    };
    expect(await release(4500)).toMatchObject({ perfect: 0, bad: 1, poor: 0 });
    expect(await release(3005)).toMatchObject({ perfect: 1, bad: 0, poor: 0 });
  },
);

// 120 BPM: bar 2 (4 s, beat 8) reverses, with notes on both sides of it.
const reversedChart = () =>
  parseChart(
    '#BPM 120\n#BPM01 -120\n#WAV02 a.wav\n#00011:0002\n#00111:0002\n#00208:01\n#00211:00020200\n#00311:02',
    'bms',
  );

test.each([
  ['forwards', [command(300, { kind: 'seek', seconds: 4.6 })]],
  ['past it and back', [command(300, { kind: 'seek', seconds: 5.5 }), command(500, { kind: 'seek', seconds: 4.6 })]],
  [
    'while paused',
    [
      command(250, { kind: 'toggle-pause' }),
      command(300, { kind: 'seek', seconds: 4.6 }),
      command(700, { kind: 'toggle-pause' }),
    ],
  ],
])('AUTO sought %s behind a reversal shows the chart mirrored at the reversal', async (_name, script) => {
  const frames: Array<{ generation: number; seconds: number; beat: number; displayBeat: number | undefined }> = [];
  await observePlay({
    driver: 'auto',
    chart: reversedChart(),
    script: [...script, command(1500, { kind: 'interrupt', reason: 'escape' })],
    onFrame: ({ generation = 0, currentSeconds, currentBeat, displayBeat }) =>
      frames.push({ generation, seconds: currentSeconds, beat: currentBeat, displayBeat }),
  });
  const seeks = script.filter((step) => 'command' in step && step.command.kind === 'seek').length;
  const sought = frames.filter((frame) => frame.generation === seeks);
  expect(sought.length).toBeGreaterThan(10);
  expect(sought[0]!.seconds).toBeCloseTo(4.6, 6);
  for (const frame of sought) expect(frame.displayBeat).toBeCloseTo(2 * 8 - frame.beat, 6);
});

test('AUTO sought behind a reversal the play ends at ends there, without showing an earlier second', async () => {
  // The text at 3.75 keeps the play going to 4.75. No note is left at the reversal at 4.0, so a play ends there.
  const chart = parseChart(
    `#BPM 120\n#BPM01 -120\n#TEXT01 end\n#WAV02 a.wav\n#00011:0002\n#00199:${'00'.repeat(7)}01\n#00208:01`,
    'bms',
  );
  const play = (script: ReturnType<typeof command>[]) => {
    const seconds: number[] = [];
    return observePlay({
      driver: 'auto',
      chart,
      audio: false,
      script,
      onFrame: (frame) => seconds.push(frame.currentSeconds),
    }).then(({ outcome, endedAtMs, summary }) => ({ outcome, endedAtMs, summary, seconds }));
  };
  const fromStart = await play([]);
  expect(fromStart.endedAtMs).toBeLessThan(4100);
  const sought = await play([command(300, { kind: 'seek', seconds: 4.6 })]);
  expect(sought).toMatchObject({ outcome: 'completed', summary: fromStart.summary });
  expect(sought.endedAtMs).toBeLessThan(400);
  expect(sought.seconds.at(-1)).toBeGreaterThanOrEqual(4.6);
});

test('AUTO sought behind a reversal the play goes on past goes on too', async () => {
  // The note at 2.5 has the reversal end a play that reaches it after 4.5. It comes at 4.0, though the seek goes to 4.6.
  const chart = parseChart(
    `#BPM 120\n#BPM01 -120\n#TEXT01 end\n#WAV02 a.wav\n#00111:00020000\n#00199:${'00'.repeat(7)}01\n#00208:01`,
    'bms',
  );
  const play = await observePlay({
    driver: 'auto',
    chart,
    audio: false,
    script: [command(300, { kind: 'seek', seconds: 4.6 }), command(1500, { kind: 'interrupt', reason: 'escape' })],
  });
  expect(play.endedAtMs).toBeGreaterThanOrEqual(1500);
});
