import { countReplayNotes } from '../replay/index.ts';
import { expect, test } from 'vite-plus/test';
import { parseBMS, parseBmson } from '@be-music/chart-parser';
import { observePlay, tap } from './characterization/harness.ts';
import { resolvePlayChart } from './play-chart.ts';

test.each([0, 50, 250])('AUTO schedules only selected sounds with a %i ms write head', async (writeAheadMs) => {
  const source = parseBMS(
    [
      '#BPM 240',
      '#WAV01 a.wav',
      '#WAV02 b.wav',
      '#00111:01',
      '#CONDITIONAL 2',
      '#WHEN AUTO==1',
      '#00211:02',
      '#00201:02',
      '#DEFAULT',
      '#00211:01',
      '#00201:01',
      '#ENDCONDITIONAL',
      '#00311:01',
    ].join('\n'),
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const played = await observePlay({
    driver: 'auto',
    chart,
    options: { conditionalChart },
    audio: { writeAheadMs, schedulesAhead: true },
  });
  const boundary = played.audio.filter((line) => line.includes(' schedule ') && line.endsWith('@2'));
  expect(boundary).toHaveLength(2);
  expect(boundary.map((line) => line.split(' ')[2]).sort()).toEqual(['01:02@2+0/1', '11:02@2+0/1']);
  for (const line of boundary) {
    const now = Number.parseFloat(line);
    expect(now).toBeGreaterThanOrEqual(2000 - 1e-6);
    expect(now).toBeLessThanOrEqual(2000 + 1000 / 60 + 1e-6);
  }
});

test.each([
  ['#00203:78', '', 4],
  ['#00209:01', '', 4],
  ['#00209:02', '', 2.994792],
  ['', '#00209:02', 3],
  ['', '#00209:01', 3],
  ['', '#00203:78', 3],
] as const)('moves shared notes and BGM for selected %s and default %s', async (chosen, fallback, seconds) => {
  const source = parseBMS(
    [
      '#BPM 240',
      '#STOP01 192',
      '#STOP02 -96',
      '#BPM03 -120',
      '#WAV01 a.wav',
      '#00111:01',
      '#CONDITIONAL 2',
      '#WHEN AUTO==1',
      chosen,
      '#00212:01',
      '#DEFAULT',
      fallback,
      '#00213:01',
      '#ENDCONDITIONAL',
      '#00311:01',
      '#00301:01',
    ].join('\n'),
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const played = await observePlay({
    driver: 'auto',
    chart,
    options: { conditionalChart },
    audio: { writeAheadMs: 50, schedulesAhead: true },
  });
  expect(played.summary).toMatchObject({ perfect: 3, poor: 0 });
  const shared = played.audio.filter((line) => line.includes(' schedule ') && line.includes('@3+0/1'));
  expect(shared.map((line) => line.split(' ').at(-1))).toEqual(['@' + seconds, '@' + seconds]);
});

test.each(['bms', 'bmson'])(
  '%s timing changes move the manual judgment, UI beat and replay together',
  async (format) => {
    const source =
      format === 'bms'
        ? parseBMS(
            [
              '#BPM 240',
              '#BPM01 120',
              '#WAV01 tap.wav',
              '#CONDITIONAL 1',
              '#WHEN COMBO>=0',
              '#00111:01',
              '#DEFAULT',
              '#00111:01',
              '#ENDCONDITIONAL',
              '#CONDITIONAL 2',
              '#WHEN COMBO>=1',
              '#00208:01',
              '#DEFAULT',
              '#ENDCONDITIONAL',
              '#00311:01',
            ].join('\n'),
          )
        : parseBmson(
            JSON.stringify({
              version: '1.0.0',
              info: { init_bpm: 240, resolution: 240, mode_hint: 'beat-7k' },
              sound_channels: [{ name: 'tap.wav', notes: [960, 2880].map((y) => ({ x: 1, y, l: 0, c: false })) }],
              conditional_blocks: [
                { y: 1920, branches: [{ when: 'COMBO>=1', bpm_events: [{ y: 1920, bpm: 120 }] }, { default: true }] },
              ],
            }),
          );
    const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
    const beats: number[] = [];
    const played = await observePlay({
      driver: 'manual',
      chart,
      options: { conditionalChart },
      script: [...tap(1000, '11'), ...tap(4000, '11')],
      onFrame: (frame) => {
        if (frame.currentSeconds >= 3 && frame.currentSeconds < 3.2) beats.push(frame.currentBeat);
      },
    });
    expect(played.summary).toMatchObject({ perfect: 2, poor: 0 });
    expect(beats[0]).toBeCloseTo(10, 1);
    const { parseReplay, serializeReplay, simulateReplay } = await import('../replay/index.ts');
    const replay = parseReplay(serializeReplay(played.replay!));
    expect(countReplayNotes(replay.chart)).toBe(2);
    expect(replay.chart.conditionalBlocks?.at(-1)?.branch).toBe(0);
    for (const ruleset of ['lr2', 'beatoraja'] as const)
      expect(simulateReplay(replay, { ruleset }).judge.pgreat).toBe(2);
  },
);

test.each([false, true])('an early hit consumes the same slot across a branch switch (long=%s)', async (long) => {
  const source = parseBMS(
    [
      '#BPM 240',
      '#WAV01 a.wav',
      '#WAV02 b.wav',
      '#CONDITIONAL 2',
      long ? '#WHEN COMBO>=0' : '#WHEN COMBO>=1',
      '#00211:02',
      '#DEFAULT',
      long ? '#00251:0101' : '#00211:01',
      '#ENDCONDITIONAL',
      '#00312:01',
    ].join('\n'),
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const played = await observePlay({
    driver: 'manual',
    chart,
    options: { conditionalChart },
    script: [...tap(1990, '11', long ? 510 : 60), ...tap(3000, '12')],
  });
  expect(played.replay?.chart.conditionalBlocks?.[0]?.branch).toBe(0);
  expect(played.summary).toMatchObject({ perfect: 2, poor: 0 });
  const { parseReplay, serializeReplay, simulateReplay } = await import('../replay/index.ts');
  const replay = parseReplay(serializeReplay(played.replay!));
  expect(replay.chart.notes).toHaveLength(2);
  if (long) expect(replay.chart.notes[0]?.endTimeUs).toBe(2500000);
  for (const ruleset of ['lr2', 'beatoraja'] as const) expect(simulateReplay(replay, { ruleset }).judge.pgreat).toBe(2);
});

test('a persistent BPM change shifts the next block and shared notes', async () => {
  const source = parseBMS(
    [
      '#BPM 240',
      '#WAV01 a.wav',
      '#CONDITIONAL 1',
      '#WHEN AUTO',
      '#00103:78',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#CONDITIONAL 2',
      '#WHEN AUTO',
      '#00203:78',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00311:01',
    ].join('\n'),
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const played = await observePlay({
    driver: 'auto',
    chart,
    options: { conditionalChart, conditionalSelections: [0, 0] },
    audio: { writeAheadMs: 50, schedulesAhead: true },
  });
  expect(
    played.audio
      .filter((line) => line.includes(' schedule ') && line.includes('@3+0/1'))
      .map((line) => line.split(' ').at(-1)),
  ).toEqual(['@5']);
});

test.each([
  [0, 0, 2.5, 6],
  [0, 1, 2.5, 5],
  [1, 0, 2, 6],
  [1, 1, 2, 5],
])('independent timing blocks %i and %i retime their own intervals', async (first, second, a, b) => {
  const source = parseBMS(
    [
      '#BPM 240',
      '#WAV01 a.wav',
      '#STOP01 96',
      '#CONDITIONAL 1',
      '#WHEN AUTO',
      '#00109:01',
      '#DEFAULT',
      '#00209:01',
      '#ENDCONDITIONAL',
      '#00211:01',
      '#CONDITIONAL 4',
      '#WHEN AUTO',
      '#00403:78',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00511:01',
    ].join('\n'),
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const played = await observePlay({
    driver: 'auto',
    chart,
    options: { conditionalChart, conditionalSelections: [first, second] },
    audio: { writeAheadMs: 50, schedulesAhead: true },
  });
  expect(played.audio.filter((line) => line.includes(' schedule ')).map((line) => line.split(' ').at(-1))).toEqual([
    '@' + a,
    '@' + (b + 0.5),
  ]);
});

test.each([
  [120, 3, 6],
  [480, 1.5, 2.25],
])('a %i BPM choice moves the next decision, its STOP, audio and replay', async (bpm, boundary, end) => {
  const source = parseBMS(
    [
      '#BPM 240',
      '#BPM01 ' + bpm,
      '#STOP01 96',
      '#WAV01 a.wav',
      '#WAV02 b.wav',
      '#CONDITIONAL 1',
      '#WHEN COMBO>=0',
      '#00108:01',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#CONDITIONAL 2',
      '#WHEN COMBO>=1',
      '#00209:01',
      '#00201:02',
      '#DEFAULT',
      '#00201:01',
      '#ENDCONDITIONAL',
      '#00111:0001',
      '#00311:01',
      '#00301:01',
    ].join('\n'),
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const played = await observePlay({
    driver: 'manual',
    chart,
    options: { conditionalChart },
    audio: { writeAheadMs: 250, schedulesAhead: true },
    script: [...tap((1 + boundary) * 500, '11'), ...tap(end * 1000, '11')],
  });
  expect(played.replay?.chart.conditionalBlocks?.[1]).toMatchObject({ branch: 0, timeUs: boundary * 1e6 });
  expect(played.summary).toMatchObject({ perfect: 2, poor: 0 });
  expect(
    played.audio
      .filter((line) => line.includes(' schedule ') && line.includes(' 01:'))
      .map((line) => line.split(' ').at(-1)),
  ).toEqual(['@' + boundary, '@' + end]);
  const { parseReplay, serializeReplay, simulateReplay } = await import('../replay/index.ts');
  const replay = parseReplay(serializeReplay(played.replay!));
  const { verifyReplayChart } = await import('../replay/chart-verification.ts');
  const { createPlayFingerprintDocument } = await import('@be-music/chart-model');
  expect(verifyReplayChart(replay, createPlayFingerprintDocument(chart, { chartPath: 'chart.bmc' }))).toEqual({
    status: 'unchecked',
    reason: 'conditional',
  });
  for (const ruleset of ['lr2', 'beatoraja'] as const) expect(simulateReplay(replay, { ruleset }).judge.pgreat).toBe(2);
});

test('the selected branch drives text and shifts the next text cue with its BPM', async () => {
  const source = parseBMS(
    [
      '#BPM 240',
      '#WAV01 tap.wav',
      '#TEXT01 "base"',
      '#TEXT02 "alternate"',
      '#TEXT03 "next"',
      '#CONDITIONAL 1',
      '#WHEN AUTO==1',
      '#00103:78',
      '#00199:02',
      '#DEFAULT',
      '#00199:01',
      '#ENDCONDITIONAL',
      '#00299:03',
      '#00311:01',
    ].join('\n'),
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const texts = new Set<string>();
  await observePlay({
    driver: 'auto',
    chart,
    options: { conditionalChart },
    onFrame: (frame) => {
      if (frame.currentSeconds >= 1.1 && frame.currentSeconds < 2.9) texts.add(frame.chartText ?? '');
      if (frame.currentSeconds >= 3.1) texts.add(frame.chartText ?? '');
    },
  });
  expect([...texts]).toEqual(['alternate', 'next']);
});

test.each([
  [1, '02'],
  [0, '04'],
] as const)('nested branches schedule only the child of parent AUTO==%i', async (auto, key) => {
  const source = parseBMS(
    [
      '#BPM 240',
      '#WAV01 a.wav',
      '#WAV02 b.wav',
      '#WAV03 c.wav',
      '#WAV04 d.wav',
      '#00111:01',
      '#CONDITIONAL 2',
      '#WHEN AUTO==' + auto,
      '#CONDITIONAL 3',
      '#WHEN AUTO==1',
      '#00311:02',
      '#00301:02',
      '#DEFAULT',
      '#00311:03',
      '#ENDCONDITIONAL',
      '#DEFAULT',
      '#CONDITIONAL 3',
      '#WHEN AUTO==1',
      '#00311:04',
      '#00301:04',
      '#DEFAULT',
      '#00311:01',
      '#ENDCONDITIONAL',
      '#ENDCONDITIONAL',
      '#00411:01',
    ].join('\n'),
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  expect(chart.events.filter((e) => e.measure === 3).map((e) => e.value)).toEqual(['01']);
  const played = await observePlay({
    driver: 'auto',
    chart,
    options: { conditionalChart },
    audio: { writeAheadMs: 250, schedulesAhead: true },
  });
  expect(
    played.audio
      .filter((line) => line.includes(' schedule ') && line.endsWith('@3'))
      .map((line) => line.split(' ')[2])
      .sort(),
  ).toEqual(['01:' + key + '@3+0/1', '11:' + key + '@3+0/1']);
});

test('nested choices at the same beat retain the default fingerprint and replay layout', async () => {
  const source = parseBMS(
    [
      '#BPM 240',
      '#WAV01 a.wav',
      '#CONDITIONAL 1',
      '#WHEN COMBO>=0',
      '#CONDITIONAL 1',
      '#WHEN COMBO>=0',
      '#00112:01',
      '#DEFAULT',
      '#00113:01',
      '#ENDCONDITIONAL',
      '#DEFAULT',
      '#00111:01',
      '#ENDCONDITIONAL',
      '#00211:01',
    ].join('\n'),
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const played = await observePlay({
    driver: 'manual',
    chart,
    options: { conditionalChart },
    script: [...tap(1000, '12'), ...tap(2000, '11')],
  });
  expect(played.summary).toMatchObject({ perfect: 2, poor: 0 });
  const { parseReplay, serializeReplay, simulateReplay } = await import('../replay/index.ts');
  const replay = parseReplay(serializeReplay(played.replay!));
  expect(replay.chart.conditionalBlocks?.map((block) => block.branch)).toEqual([0, 0]);
  const { verifyReplayChart } = await import('../replay/chart-verification.ts');
  const { createPlayFingerprintDocument } = await import('@be-music/chart-model');
  expect(verifyReplayChart(replay, createPlayFingerprintDocument(chart, { chartPath: 'chart.bmc' }))).toEqual({
    status: 'unchecked',
    reason: 'conditional',
  });
  for (const ruleset of ['lr2', 'beatoraja'] as const) expect(simulateReplay(replay, { ruleset }).judge.pgreat).toBe(2);
});

test.each([
  [0.5, 1.5],
  [2, 3],
])('branch length %s shifts the next choice, shared notes and BGM', async (length, at) => {
  const source = parseBMS(
    [
      '#BPM 240',
      '#WAV01 a.wav',
      '#WAV02 b.wav',
      '#CONDITIONAL 1',
      '#WHEN COMBO>=0',
      '#00102:' + length,
      '#DEFAULT',
      '#00102:1',
      '#ENDCONDITIONAL',
      '#CONDITIONAL 2',
      '#WHEN COMBO>=0',
      '#00201:02',
      '#DEFAULT',
      '#00201:01',
      '#ENDCONDITIONAL',
      '#00211:01',
      '#00311:01',
    ].join('\n'),
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const played = await observePlay({
    driver: 'manual',
    chart,
    options: { conditionalChart },
    script: [...tap(at * 1000, '11'), ...tap((at + 1) * 1000, '11')],
    audio: { writeAheadMs: 250, schedulesAhead: true },
  });
  expect(played.replay?.chart.conditionalBlocks?.[1]?.timeUs).toBe(at * 1e6);
  expect(played.summary).toMatchObject({ perfect: 2, poor: 0 });
  expect(played.audio.some((line) => line.includes(' schedule 01:02') && line.endsWith('@' + at))).toBe(true);
  const { simulateReplay } = await import('../replay/index.ts');
  for (const ruleset of ['lr2', 'beatoraja'] as const)
    expect(simulateReplay(played.replay!, { ruleset }).judge.pgreat).toBe(2);
});

test.each([false, true])('overlapping BPM and STOP choices carry into shared audio (practice %s)', async (practice) => {
  const source = parseBMS(
    [
      '#BPM 240',
      '#STOP01 96',
      '#WAV01 a.wav',
      '#CONDITIONAL 1',
      '#WHEN COMBO>=0',
      '#00303:78',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#CONDITIONAL 2',
      '#WHEN COMBO>=0',
      '#00209:01',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00411:01',
      '#00401:01',
      '#00712:01',
    ].join('\n'),
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const played = await observePlay({
    driver: 'manual',
    chart,
    options: {
      judgeRuleset: 'beatoraja',
      conditionalChart,
      ...(practice
        ? { practice: { startMs: 1000, endMs: 5000, startGauge: 20, gauge: 'NORMAL' as const, restBarsAfter: 0 } }
        : {}),
    },
    script: [...tap(5500, '11')],
    audio: { writeAheadMs: 250, schedulesAhead: true },
  });
  expect(played.audio.some((line) => line.includes(' schedule 01:01@4') && line.endsWith('@5.5'))).toBe(true);
  expect(played.summary?.perfect).toBe(1);
  if (practice) {
    expect(played.summary?.poor).toBe(0);
    expect(played.endedAtMs).toBeGreaterThanOrEqual(7500);
    expect(played.endedAtMs).toBeLessThan(11000);
  }
});

test.each(['REMOVE', 'ADD', 'SOFTLANDING-1', 'SOFTLANDING-2'] as const)(
  '%s keeps the selected STOP and tempo in audio, frames and replay',
  async (scrollModifier) => {
    const source = parseBMS(
      [
        '#BPM 240',
        '#BPM01 120',
        '#STOP01 96',
        '#WAV01 a.wav',
        '#CONDITIONAL 1',
        '#WHEN COMBO>=0',
        '#00308:01',
        '#DEFAULT',
        '#ENDCONDITIONAL',
        '#CONDITIONAL 2',
        '#WHEN COMBO>=0',
        '#00209:01',
        '#DEFAULT',
        '#ENDCONDITIONAL',
        '#00411:01',
        '#00401:01',
        '#00512:01',
      ].join('\n'),
    );
    const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
    const { preparePlaybackChart } = await import('./bootstrap.ts');
    const { resolveChart } = await import('@be-music/chart-model');
    const preparedChart = preparePlaybackChart(
      resolveChart(chart),
      { conditionalChart, scrollModifier, scrollSection: 1 },
      0,
      () => 0.75,
    );
    const selected: number[] = [];
    preparedChart.onConditionalTimeline = (active) => {
      selected.push(active.beatResolver.measureToBeat(4));
      expect(active.scroll).toEqual(preparedChart.resolvedChart.scroll);
    };
    const beats: number[] = [];
    const played = await observePlay({
      driver: 'manual',
      chart,
      options: { conditionalChart, scrollModifier, scrollSection: 1, preparedChart },
      script: [...tap(5500, '11'), ...tap(7500, '12')],
      audio: { writeAheadMs: 250, schedulesAhead: true },
      onFrame: (frame) => {
        if (frame.currentSeconds >= 4.5 && frame.currentSeconds < 5) {
          const expected =
            scrollModifier === 'REMOVE' ? frame.currentSeconds * 4 : 12 + (frame.currentSeconds - 3.5) * 2;
          beats.push(frame.currentBeat - expected);
        }
      },
    });
    expect(played.summary?.perfect).toBe(2);
    expect(played.audio.some((line) => line.includes(' schedule 01:01@4') && line.endsWith('@5.5'))).toBe(true);
    expect(selected.at(-1)).toBe(scrollModifier === 'REMOVE' ? 22 : 16);
    expect(beats.length).toBeGreaterThan(0);
    for (const delta of beats) expect(delta).toBeCloseTo(0, 6);
    const { parseReplay, serializeReplay, simulateReplay } = await import('../replay/index.ts');
    const replay = parseReplay(serializeReplay(played.replay!));
    expect(replay.play.scroll?.modifier).toBe(scrollModifier);
    if (scrollModifier === 'REMOVE') expect(replay.play.scroll).toEqual({ modifier: 'REMOVE', changed: true });
    for (const ruleset of ['lr2', 'beatoraja'] as const)
      expect(simulateReplay(replay, { ruleset }).judge.pgreat).toBe(2);
  },
);

test('REMOVE records no assist when a selected branch drops the only tempo change', async () => {
  const { chart, conditionalChart } = resolvePlayChart(
    parseBMS(
      [
        '#BPM 240',
        '#WAV01 a.wav',
        '#CONDITIONAL 1',
        '#WHEN COMBO>=0',
        '#DEFAULT',
        '#00103:78',
        '#ENDCONDITIONAL',
        '#00251:01',
        '#00351:01',
      ].join('\n'),
    ),
    { conditionalBranches: true },
  );
  const result = await observePlay({ driver: 'auto', chart, options: { conditionalChart, scrollModifier: 'REMOVE' } });
  expect(result.replay?.play.scroll).toEqual({ modifier: 'REMOVE', changed: false });
  expect(result.replay?.chart.notes).toContainEqual(expect.objectContaining({ timeUs: 2000000, endTimeUs: 3000000 }));
});

test.each([1, 1.5])('an off-frame decision wakes at its audible deadline at tempo %s', async (speed) => {
  const source = parseBMS(
    [
      '#BPM 239',
      '#WAV01 a.wav',
      '#CONDITIONAL 1',
      '#WHEN AUTO==1',
      '#00101:01',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00211:01',
    ].join('\n'),
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const played = await observePlay({
    driver: 'auto',
    chart,
    options: { conditionalChart, speed },
    audio: { writeAheadMs: 250, schedulesAhead: true },
  });
  const line = played.audio.find((line) => line.includes(' schedule 01:01@1'));
  const dueMs = 240000 / 239 / speed;
  expect(Number.parseFloat(line ?? '')).toBeCloseTo(dueMs, 2);
  expect(Number(line?.split('@').at(-1))).toBeCloseTo(dueMs / 1000, 5);
});
