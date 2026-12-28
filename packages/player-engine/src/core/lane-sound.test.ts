import { parseBMS } from '@be-music/chart-parser/core';
import { describe, expect, test } from 'vite-plus/test';
import { readAudioCalls } from './characterization/conditional.ts';
import { observePlay, tap } from './characterization/harness.ts';
import { resolvePlayChart } from './play-chart.ts';

/*
 * The keysound of a press that judges no note. At BPM 240 a measure lasts one second: notes `01` and `02` on key 1 at
 * 2 s and 4 s, and an invisible note `03` at 3 s.
 */
const HEADER = ['#BPM 240', '#RANK 3', '#WAV01 a.wav', '#WAV02 b.wav', '#WAV03 c.wav'];
const NOTES = ['#00211:01', '#00331:03', '#00411:02'];

/** The sound a press of key 1 at `atMs` makes, after the note at 2 s was hit if that is in the past. */
async function soundAt(atMs: number, judgeRuleset: 'lr2' | 'beatoraja' | 'dx' | 'plugout', lines = NOTES) {
  const { chart } = resolvePlayChart(parseBMS([...HEADER, ...lines].join('\n')));
  const { audio } = await observePlay({
    driver: 'manual',
    chart,
    options: { judgeRuleset },
    script: [...(atMs > 2000 ? tap(2000, '11', 5) : []), ...tap(atMs, '11', 5)],
  });
  const calls = readAudioCalls(audio, /^[13]1:/).filter(([ms]) => Math.abs(ms - atMs) < 20);
  return calls.map(([, call]) => call.split(' ')[1]!.split('@')[0]);
}

describe('the sound of a press that judges no note', () => {
  test.each(['lr2', 'beatoraja', 'dx', 'plugout'] as const)(
    'starts at the first note of the lane under %s',
    async (ruleset) => {
      expect(await soundAt(300, ruleset)).toEqual(['11:01']);
    },
  );

  test.each([
    // An empty POOR sounds the note it is about: less than a second ahead under LR2, half a second under beatoraja.
    { ruleset: 'lr2', atMs: 3100, sound: '11:02' },
    { ruleset: 'beatoraja', atMs: 3600, sound: '11:02' },
    // Before that it is the last note, or invisible note, the lane has got to.
    { ruleset: 'lr2', atMs: 2900, sound: '11:01' },
    { ruleset: 'beatoraja', atMs: 2900, sound: '11:01' },
    { ruleset: 'beatoraja', atMs: 3100, sound: '31:03' },
  ] as const)('is $sound at $atMs ms under $ruleset', async ({ ruleset, atMs, sound }) => {
    expect(await soundAt(atMs, ruleset)).toEqual([sound]);
  });

  test('is that of the last note after it was judged', async () => {
    expect(await soundAt(2300, 'lr2', ['#00211:01'])).toEqual(['11:01']);
    expect(await soundAt(2900, 'beatoraja', ['#00211:01'])).toEqual(['11:01']);
  });

  test('is none while a mine is next on the lane under LR2', async () => {
    const mined = [...NOTES, '#003D1:0001'];
    // The mine is at 3.5 s.
    expect(await soundAt(3300, 'lr2', mined)).toEqual([]);
    expect(await soundAt(3550, 'lr2', mined)).toEqual(['11:02']);
    expect(await soundAt(3300, 'beatoraja', mined)).toEqual(['31:03']);
  });
});
