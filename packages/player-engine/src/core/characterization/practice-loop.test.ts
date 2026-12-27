import { describe, expect, test } from 'vite-plus/test';
import { parseChart } from '@be-music/chart-parser';
import { command, observePlay, tap } from './harness.ts';
import type { PlayPractice } from '../practice.ts';

// 120 BPM, a bar every 2 s: taps on 11 at 1.0, 4.0, 5.0, 6.0, 7.0 and 9.0. The range [4.5, 6.5) holds the taps at 5.0 and
// 6.0. It starts in bar 2 and ends in bar 3 (#954), so the play starts at the head of bar 1 (2.0) on the play clock's 0
// and loops at the head of bar 4 (8.0), 6000 ms later.
const loopChart = () =>
  parseChart(
    [
      '#PLAYER 1',
      '#TITLE loop',
      '#BPM 120',
      '#RANK 2',
      '#TOTAL 160',
      '#WAV02 key.wav',
      '#00011:0002',
      '#00211:0202',
      '#00311:0202',
      '#00411:0002',
      '',
    ].join('\n'),
    'bms',
  );
const range = { startMs: 4500, endMs: 6500, gauge: 'NORMAL', startGauge: 20 } satisfies PlayPractice;

describe('PRACTICE loop (#949)', () => {
  test('goes back to the start in place once the play is over, with the practice score and gauge', async () => {
    const play = await observePlay({
      driver: 'manual',
      chart: loopChart(),
      options: { judgeRuleset: 'beatoraja', practice: { ...range, loop: true } },
      // The first time through, 11 @ 5.0 is hit; the second time through, nothing is.
      script: [...tap(3000, '11'), command(11_950, { kind: 'interrupt', reason: 'escape' })],
      captureAt: [4.4, 7.9],
    });
    // The play was never finished and made again: after the seek to its start, one more back to 2.0 on the first tick past
    // the head of bar 4 (8.0), seamlessly (the 10 ms past 8.0 carried over), of the next generation, and the same audio
    // session from the start to the ESC.
    expect(play.frames.generations).toEqual([
      '0.000 generation=1 seconds=2 output=0 tempo=1',
      '6010.000 generation=2 seconds=2.01 output=6.01 tempo=1',
    ]);
    expect(play.audio.filter((entry) => / (start|seek 2(\.01)?|dispose|finish)$/.test(entry))).toEqual([
      '0.000 start',
      '0.000 seek 2',
      '6010.000 seek 2.01',
      '11950.000 dispose',
    ]);
    // The second time through starts from nothing: no judgment yet just before the range, the starting gauge, and by
    // its end two misses and none of the first time's hit.
    expect(play.captured?.['4.4']?.counts).toMatchObject({ perfect: 0, great: 0, poor: 0, exScore: 0, combo: 0 });
    expect(play.captured?.['4.4']?.gauge).toBe(20);
    expect(play.captured?.['4.4']?.notes).toEqual([]);
    expect(play.captured?.['7.9']?.counts).toMatchObject({ perfect: 0, poor: 2, exScore: 0 });
    expect(play.summary).toMatchObject({ perfect: 0, poor: 2, exScore: 0 });
    expect(play.replay).toBeUndefined();
  });

  test('goes back to the start when a survival gauge empties instead of ending the play', async () => {
    const play = await observePlay({
      driver: 'manual',
      chart: loopChart(),
      options: {
        judgeRuleset: 'beatoraja',
        endOnFailure: true,
        practice: { ...range, gauge: 'HARD', startGauge: 2, loop: true },
      },
      script: [command(5000, { kind: 'interrupt', reason: 'escape' })],
    });
    expect(play.outcome).toBe('completed');
    // The first miss at 5.0 + the BAD reach empties the 2 % gauge; the play starts again from 2.0 at once, before the
    // range is over.
    const restarts = play.frames.generations?.slice(1) ?? [];
    expect(restarts.length).toBeGreaterThanOrEqual(1);
    expect(restarts[0]).toMatch(/generation=2 seconds=2 /);
    expect(Number.parseFloat(restarts[0]!)).toBeLessThan(4500);
    expect(play.summary?.gauge?.failedMidPlay).not.toBe(true);
  });

  test('with no rest, leads the first round in by a bar and loops back to the range at its end, seamlessly', async () => {
    // Bar 2 alone, [4.0, 6.0): the first round starts at the head of bar 1 (2.0); each loop goes back to 4.0 the moment
    // the play reaches 6.0, carrying the time past it, without waiting for 11 @ 6.0's judgment.
    const play = await observePlay({
      driver: 'manual',
      chart: loopChart(),
      options: {
        judgeRuleset: 'beatoraja',
        practice: { ...range, startMs: 4000, endMs: 6000, restBarsBefore: 0, restBarsAfter: 0, loop: true },
      },
      script: [command(7_000, { kind: 'interrupt', reason: 'escape' })],
    });
    const generations = play.frames.generations ?? [];
    expect(generations[0]).toBe('0.000 generation=1 seconds=2 output=0 tempo=1');
    // The play reaches 6.0 on the play clock's 4000 and goes on from 4.0 plus the overshoot.
    const loop = /^(\S+) generation=2 seconds=(\S+) /.exec(generations[1] ?? '');
    expect(loop).not.toBeNull();
    const [atMs, seconds] = [Number(loop![1]), Number(loop![2])];
    expect(atMs).toBeGreaterThanOrEqual(4000);
    expect(atMs).toBeLessThan(4050);
    expect(seconds).toBeCloseTo(4 + (atMs - 4000) / 1000, 3);
    // The next loop is the range's two seconds later: it starts at 4.0, not 2.0.
    expect(generations[2]).toMatch(/generation=3 seconds=4(\.0\d*)? /);
  });

  test('a seamless loop leaves the note on the range’s first beat to be hit, though it went past its start', async () => {
    // Bar 2 alone, [4.0, 6.0), with 11 @ 4.0 on its first beat. The play loops a tick past 6.0 (the play clock's 4000)
    // to just past 4.0, and a press there still hits 11 @ 4.0 instead of finding it consumed.
    const play = await observePlay({
      driver: 'manual',
      chart: loopChart(),
      options: {
        judgeRuleset: 'beatoraja',
        practice: { ...range, startMs: 4000, endMs: 6000, restBarsBefore: 0, restBarsAfter: 0, loop: true },
      },
      script: [...tap(4030, '11'), command(4_500, { kind: 'interrupt', reason: 'escape' })],
    });
    expect(play.frames.generations?.[1]).toMatch(/generation=2 seconds=4\.0\d* /);
    expect(play.summary?.poor).toBe(0);
    expect((play.summary?.perfect ?? 0) + (play.summary?.great ?? 0)).toBe(1);
  });

  describe('a press around the loop, meant for the next round’s first beat', () => {
    // Bar 2 with 11 @ 4.0 on its first beat, which the first round hits on the play clock's 2000.
    const loopBar = (restBarsAfter: number, extra: readonly string[] = []) => ({
      driver: 'manual' as const,
      chart: parseChart(
        ['#PLAYER 1', '#BPM 120', '#RANK 2', '#TOTAL 160', '#WAV02 key.wav', '#00211:0200', ...extra].join('\n'),
        'bms',
      ),
      options: {
        practice: { ...range, startMs: 4000, endMs: 6000, restBarsBefore: 0, restBarsAfter, loop: true },
      },
    });
    const judged = (judges: readonly string[], fromMs: number): string[] =>
      judges
        .filter((entry) => Number.parseFloat(entry) >= fromMs)
        .map((entry) =>
          entry
            .replace(/^\S+ /, '')
            .replace(/combo=\S+ /, '')
            .replace(/ gauge.*/, ''),
        );

    for (const [judgeRuleset, gauge] of [
      ['lr2', 'GROOVE'],
      ['beatoraja', 'NORMAL'],
      ['dx', 'NORMAL'],
      ['plugout', 'NORMAL'],
    ] as const) {
      test.each([
        [0, -60],
        [0, -10],
        [0, 0],
        [0, 10],
        [1, -60],
        [1, 10],
      ])(`${judgeRuleset}: with %i bars of rest after, pressed %i ms off it, hits it`, async (restAfter, offMs) => {
        const base = loopBar(restAfter);
        const beatMs = 4000 + restAfter * 2000;
        const play = await observePlay({
          ...base,
          options: { ...base.options, practice: { ...base.options.practice, gauge }, judgeRuleset },
          script: [
            ...tap(2000, '11'),
            ...tap(beatMs + offMs, '11'),
            command(beatMs + 500, { kind: 'interrupt', reason: 'escape' }),
          ],
        });
        const [hit, ...rest] = judged(play.judges, 2500);
        expect(rest).toEqual([]);
        expect(hit).toMatch(/^(PERFECT|GREAT|GOOD) ch=11/);
        expect(Number(/delta=(\S+)/.exec(hit!)?.[1] ?? 0)).toBeCloseTo(offMs, 0);
        expect(play.summary).toMatchObject({ bad: 0, poor: 0, emptyPoor: 0 });
      });
    }

    test('sounds the note at the press, and goes on from there after the loop', async () => {
      const base = loopBar(0);
      const play = await observePlay({
        ...base,
        options: { ...base.options, judgeRuleset: 'beatoraja' },
        script: [...tap(2000, '11'), ...tap(3940, '11'), command(4_500, { kind: 'interrupt', reason: 'escape' })],
      });
      const sounds = play.audio.filter((entry) => / (trigger|trigger-at|seek) /.test(entry)).slice(2);
      expect(sounds.map((entry) => entry.replace(/^\S+ /, ''))).toEqual([
        'trigger 11:02@2+0/2',
        expect.stringMatching(/^seek 4(\.0\d*)?$/),
        expect.stringMatching(/^trigger-at 11:02@2\+0\/2 \+0\.0[67]/),
      ]);
      expect(sounds[0]).toMatch(/^3940\.000 /);
    });

    test('hits it when the engine hears of the press only after the loop', async () => {
      const base = loopBar(0);
      const play = await observePlay({
        ...base,
        options: { ...base.options, judgeRuleset: 'beatoraja' },
        script: [
          ...tap(2000, '11'),
          { atMs: 4015, down: ['11'], pressedAtMs: 3990 },
          command(4_500, { kind: 'interrupt', reason: 'escape' }),
        ],
      });
      expect(judged(play.judges, 2500)).toEqual([expect.stringMatching(/^PERFECT ch=11 delta=-(10|9\.99)/)]);
    });

    test('ANY KEY takes it to that note from any lane', async () => {
      const base = loopBar(0, ['#00312:02']);
      const play = await observePlay({
        ...base,
        options: { ...base.options, judgeRuleset: 'beatoraja', anyKey: true },
        script: [...tap(2000, '12'), ...tap(3970, '12'), command(4_500, { kind: 'interrupt', reason: 'escape' })],
      });
      expect(judged(play.judges, 2500)).toEqual([expect.stringMatching(/^GREAT ch=11 delta=-30/)]);
    });

    test('holds a long note from there, and lets it go when the key comes up', async () => {
      const base = loopBar(0, ['#LNTYPE 1', '#00253:0202']);
      const hold = (upMs: number) =>
        observePlay({
          ...base,
          options: { ...base.options, judgeRuleset: 'beatoraja' },
          script: [
            ...tap(2000, '13', 1000),
            { atMs: 3970, down: ['13'] },
            { atMs: upMs, up: ['13'] },
            command(5_500, { kind: 'interrupt', reason: 'escape' }),
          ],
        });
      expect(judged((await hold(5000)).judges, 3500).filter((entry) => entry.includes('ch=13'))).toEqual([
        expect.stringMatching(/^(PERFECT|GREAT) ch=13/),
      ]);
      // Let go before the loop, it breaks in the next round.
      expect(judged((await hold(3990)).judges, 3500).filter((entry) => entry.includes('ch=13'))).toEqual([
        expect.stringMatching(/^(BAD|POOR) ch=13/),
      ]);
    });

    test('a press that hits a note of the round that ends stays there', async () => {
      // 11 @ 5.875 is 125 ms before the loop: the press late for it takes it, and the next round's first beat is missed.
      const base = loopBar(0, [`#00211:${'00'.repeat(15)}02`]);
      const play = await observePlay({
        ...base,
        options: { ...base.options, judgeRuleset: 'beatoraja' },
        script: [...tap(2000, '11'), ...tap(3890, '11'), command(4_500, { kind: 'interrupt', reason: 'escape' })],
      });
      expect(judged(play.judges, 2500)).toEqual([
        expect.stringMatching(/^(PERFECT|GREAT) ch=11/),
        expect.stringMatching(/^POOR ch=11/),
      ]);
    });
  });

  test('AUTO plays the range’s first beat each time round, on its tick rather than as a sound already ringing', async () => {
    const play = await observePlay({
      driver: 'auto',
      chart: loopChart(),
      options: {
        judgeRuleset: 'beatoraja',
        practice: { ...range, startMs: 4000, endMs: 6000, restBarsBefore: 0, restBarsAfter: 0, loop: true },
      },
      script: [command(4_500, { kind: 'interrupt', reason: 'escape' })],
    });
    expect(play.frames.generations?.[1]).toMatch(/generation=2 seconds=4\.0\d* /);
    // After the loop's seek 11 @ 4.0 is no sound started partway: it is played (and judged) on the next tick.
    const seek = play.audio.findIndex((entry) => / seek 4\.0\d*$/.test(entry));
    expect(seek).toBeGreaterThan(0);
    const after = play.audio.slice(seek + 1);
    expect(after.some((entry) => /trigger-at .*11/.test(entry))).toBe(false);
    expect(after.some((entry) => / trigger .*11/.test(entry))).toBe(true);
    expect(play.summary?.perfect).toBe(1);
  });

  test('a practice play without the loop ends at the head of the bar after its range', async () => {
    const play = await observePlay({
      driver: 'manual',
      chart: loopChart(),
      options: { judgeRuleset: 'beatoraja', practice: range },
      script: tap(3000, '11'),
      audio: false,
    });
    expect(play.outcome).toBe('completed');
    expect(play.frames.generations).toHaveLength(1);
    expect(play.summary).toMatchObject({ perfect: 1, poor: 1 });
    // Without audio to play out, the play ends once its chart (to 8.0) is over and judged: 6000 ms after its start.
    expect(play.endedAtMs).toBeGreaterThanOrEqual(6000);
    expect(play.endedAtMs).toBeLessThan(6100);
  });
});

test.each([
  [120, 7500],
  [480, 4500],
])('overlapping choices reset on a practice loop after a change to %i BPM', async (bpm, end) => {
  const { resolvePlayChart } = await import('../play-chart.ts');
  const source = parseChart(
    [
      '#BPM 240',
      '#BPM01 ' + bpm,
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
      '#00712:01',
    ].join('\n'),
    'bms',
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const at = bpm === 120 ? 5500 : 4000;
  const played = await observePlay({
    driver: 'manual',
    chart,
    audio: { writeAheadMs: 250, schedulesAhead: true },
    options: {
      conditionalChart,
      judgeRuleset: 'beatoraja',
      practice: { ...range, startMs: 0, endMs: 5000, restBarsAfter: 0, loop: true },
    },
    script: [
      ...tap(at, '11'),
      ...tap(end + at, '11'),
      command(end + at + 200, { kind: 'interrupt', reason: 'escape' }),
    ],
  });
  expect(played.frames.generations?.at(-1)).toContain('generation=1');
  expect(Number.parseFloat(played.frames.generations?.at(-1) ?? '')).toBeCloseTo(end, -2);
  expect(played.summary?.perfect).toBe(1);
  expect(played.audio.filter((line) => line.includes(' schedule 01:01@4'))).toHaveLength(2);
});

test.each([true, false])('practice recomputes the range when a branch selects negative BPM: %s', async (reverse) => {
  const { resolvePlayChart } = await import('../play-chart.ts');
  const source = parseChart(
    [
      '#BPM 240',
      '#BPM01 -120',
      '#WAV01 key.wav',
      '#CONDITIONAL 1',
      '#WHEN COMBO>=0',
      reverse ? '#00208:01' : '#00203:F0',
      '#DEFAULT',
      reverse ? '#00203:F0' : '#00208:01',
      '#ENDCONDITIONAL',
      '#00101:01',
      '#00301:01',
      '#00311:01',
      '#00612:01',
    ].join('\n'),
    'bms',
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const end = reverse ? 6000 : 4000;
  const played = await observePlay({
    driver: 'manual',
    chart,
    audio: { writeAheadMs: 250, schedulesAhead: true },
    options: {
      conditionalChart,
      judgeRuleset: 'beatoraja',
      practice: { ...range, startMs: 0, endMs: reverse ? 4000 : 6000, restBarsAfter: 0, loop: true },
    },
    script: [
      ...tap(3000, '11'),
      ...tap(end + 3000, '11'),
      command(end + 3500, { kind: 'interrupt', reason: 'escape' }),
    ],
  });
  expect(Number.parseFloat(played.frames.generations?.at(-1) ?? '')).toBeCloseTo(end, -2);
  expect(played.audio.filter((line) => line.includes(' schedule 01:01@1'))).toHaveLength(2);
  expect(played.audio.filter((line) => line.includes(' schedule 01:01@3'))).toHaveLength(reverse ? 0 : 2);
  expect(played.summary?.perfect).toBe(reverse ? 0 : 1);
});

test('a practice seek resumes BGM on the reversal tick but skips later sounds', async () => {
  const { resolvePlayChart } = await import('../play-chart.ts');
  const source = parseChart(
    [
      '#BPM 240',
      '#BPM01 -120',
      '#WAV01 song.wav',
      '#CONDITIONAL 1',
      '#WHEN COMBO>=0',
      '#00208:01',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00111:01',
      '#00201:01',
      '#00301:01',
      '#00611:01',
    ].join('\n'),
    'bms',
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const played = await observePlay({
    driver: 'auto',
    chart,
    options: {
      conditionalChart,
      judgeRuleset: 'beatoraja',
      practice: { ...range, startMs: 0, endMs: 5000, restBarsAfter: 0 },
    },
    script: [command(1500, { kind: 'seek', seconds: 4.5 }), command(2100, { kind: 'interrupt', reason: 'escape' })],
  });
  const resumed = played.audio.filter((line) => line.includes('trigger-at 01:'));
  expect(resumed).toEqual([expect.stringContaining('01:01@2+0/1 +2.5')]);
});
