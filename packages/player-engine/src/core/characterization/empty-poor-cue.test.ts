import { parseBMS } from '@be-music/chart-parser';
import { expect, test } from 'vite-plus/test';
import { observePlay, tap } from './harness.ts';

/** The POOR cues of a play, each as its time and the combo and lane it carries. */
const poorCues = (judges: readonly string[]): string[] =>
  judges.filter((cue) => cue.includes(' POOR ')).map((cue) => cue.replace(/ gauge=.*$/, ''));

// 120 BPM: the notes on key 1 are at 1.0 s and 3.0 s.
const SINGLE = '#PLAYER 1\n#BPM 120\n#TOTAL 300\n#WAV01 a.wav\n#00011:0001\n#00111:0001';
const DOUBLE = `${SINGLE.replace('#PLAYER 1', '#PLAYER 3')}\n#00021:0001\n#00121:0001`;

/** Plays every note of `lanes` exactly, with one more press on `extraLane`. */
const script = (lanes: readonly string[], extraAtMs: number, extraLane: string) =>
  [...lanes.flatMap((lane) => [...tap(1000, lane), ...tap(3000, lane)]), ...tap(extraAtMs, extraLane)].sort(
    (left, right) => left.atMs - right.atMs,
  );

// The extra press is past BAD but inside the ruleset's empty-POOR reach: beatoraja's late side, LR2's early-only one.
// It breaks the combo in beatoraja's 5-key mode alone.
test.each([
  ['beatoraja', '21', 1150, 0],
  ['beatoraja', '11', 1150, 0],
  ['lr2', '21', 2500, 1],
  ['lr2', '11', 2500, 1],
] as const)(
  "%s: a two-player play's empty POOR on lane %s cues that lane with its player's combo",
  async (judgeRuleset, extraLane, extraAtMs, combo) => {
    const play = await observePlay({
      driver: 'manual',
      chart: parseBMS(SINGLE),
      script: script(['11', '21'], extraAtMs, extraLane),
      options: { judgeRuleset, battleMode: 'TWO-PLAYER' },
    });
    const second = extraLane === '21';
    expect(play.summary).toMatchObject({ perfect: 2, poor: 0, emptyPoor: second ? 0 : 1 });
    expect(play.summary!.secondPlayer).toMatchObject({ perfect: 2, poor: 0, emptyPoor: second ? 1 : 0 });
    expect(poorCues(play.judges)).toEqual([`${extraAtMs}.000 POOR combo=${combo} ch=${extraLane}`]);
  },
);

test.each(['lr2', 'beatoraja'] as const)(
  '%s: a one-player double play cues an empty POOR on the lane pressed',
  async (judgeRuleset) => {
    const play = await observePlay({
      driver: 'manual',
      chart: parseBMS(DOUBLE),
      script: script(['11', '21'], 2600, '21'),
      options: { judgeRuleset },
    });
    expect(play.summary).toMatchObject({ perfect: 4, poor: 0, emptyPoor: 1 });
    expect(poorCues(play.judges)).toEqual([expect.stringMatching(/^2600\.000 POOR combo=\d ch=21$/)]);
  },
);

test('lr2: a press on a lane whose long note is held cues its empty POOR on that lane', async () => {
  // Key 1 holds a long note from 1.0 s to 3.0 s. Each player holds it; the 2P player presses the lane again at 2.0 s.
  const play = await observePlay({
    driver: 'manual',
    chart: parseBMS('#PLAYER 1\n#BPM 120\n#TOTAL 300\n#LNTYPE 1\n#WAV01 a.wav\n#00051:0001\n#00151:0001'),
    script: [
      { atMs: 1000, down: ['11', '21'] },
      { atMs: 2000, down: ['21'] },
      { atMs: 3000, up: ['11', '21'] },
    ],
    options: { judgeRuleset: 'lr2', battleMode: 'TWO-PLAYER' },
  });
  expect(play.summary).toMatchObject({ poor: 0, emptyPoor: 0 });
  expect(play.summary!.secondPlayer).toMatchObject({ poor: 0, emptyPoor: 1 });
  expect(poorCues(play.judges)).toEqual([expect.stringMatching(/^2000\.000 POOR combo=\d ch=21$/)]);
  // The press is timed against the head, 1 s before it.
  expect(play.emptyPoorDeltasMs).toEqual([1000]);
});

// 120 BPM: the notes on key 1 are at 1.0 s and 1.5 s.
const CLOSE = '#PLAYER 1\n#BPM 120\n#TOTAL 300\n#WAV01 a.wav\n#00011:00000101';

test.each([
  ['late, for the note before', SINGLE, [1000, 3000], 1140, 140],
  ['early, for the note ahead', SINGLE, [1000, 3000], 2600, -400],
  ['between two notes in reach, for the nearer one', CLOSE, [1000, 1500], 1140, 140],
] as const)('beatoraja: an empty POOR tells how far off its press was: %s', async (_, chart, notes, atMs, deltaMs) => {
  const play = await observePlay({
    driver: 'manual',
    chart: parseBMS(chart),
    script: [...notes.flatMap((at) => tap(at, '11')), ...tap(atMs, '11')].sort((a, b) => a.atMs - b.atMs),
    options: { judgeRuleset: 'beatoraja' },
  });
  expect(play.emptyPoorDeltasMs).toEqual([deltaMs]);
  // The press counts as neither FAST nor SLOW: the cue has no timing of its own.
  expect(play.judges.filter((cue) => cue.includes(' POOR '))).toEqual([expect.not.stringContaining('delta=')]);
  expect(play.summary).toMatchObject({ poor: 0, emptyPoor: 1, fast: 0, slow: 0 });
});
