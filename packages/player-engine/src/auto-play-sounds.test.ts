import { listAutoPlaySounds, resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import type { BeMusicEvent, BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { createScheduledInputRuntime } from './test-support/player-fixtures.ts';
import { autoPlay } from './test-support/virtual-player.ts';

/** The objects an AUTO play of `json` sounds, in the order it sounds them. */
async function soundedBy(json: BeMusicJSON): Promise<string[]> {
  const sounded: BeMusicEvent[] = [];
  await autoPlay(json, {
    leadInMs: 0,
    audio: true,
    tui: false,
    createAudioSession: async () => ({
      backendLabel: 'recording-audio',
      chartStartDelayMs: 0,
      start: () => undefined,
      pause: () => undefined,
      resume: () => undefined,
      finish: async () => undefined,
      dispose: async () => undefined,
      triggerEvent: (event) => {
        sounded.push(event);
      },
      stopChannel: () => undefined,
    }),
    // A play past a negative-BPM reversal goes on until the player leaves it.
    createInputRuntime: createScheduledInputRuntime([
      { delayMs: 6000, command: { kind: 'interrupt', reason: 'escape' } },
    ]),
  });
  return sounded.map(nameOf);
}

const nameOf = (event: BeMusicEvent): string =>
  `${event.measure}+${event.position.join('/')} ${event.channel}:${event.value}`;

const HEADER = [
  '#BPM 240',
  '#WAV01 a.wav',
  '#WAV02 b.wav',
  '#WAV03 bgm.wav',
  '#BPM02 -240',
  '#LNOBJ 04',
  '#WAV04 end.wav',
];

// Previews, offline renders and loudness measurements take the sounds of `listAutoPlaySounds` for an AUTO play's.
describe('an AUTO play sounds what listAutoPlaySounds lists', () => {
  test.each([
    ['the BGM and the notes of both sides', ['#00001:0303', '#00011:0102', '#00121:02', '#00116:0001']],
    ['no invisible note', ['#00031:0102', '#00011:0100', '#0013A:01', '#00141:02', '#00101:03']],
    ['the start of a long note, not its end', ['#00011:0104', '#00112:02000004', '#00101:03']],
    ['no mine', ['#000D1:000A', '#00011:01', '#00101:03']],
    [
      'nothing past a negative-BPM reversal but the BGM on it',
      ['#00101:03', '#00111:01', '#00208:02', '#00201:03', '#00211:01', '#00301:03', '#00311:02'],
    ],
  ])('%s', async (_, lines) => {
    const json = parseChart([...HEADER, ...lines].join('\n'), 'bms');
    const listed = listAutoPlaySounds(resolveChart(json)).map(({ event }) => nameOf(event));
    expect(listed.length).toBeGreaterThan(0);
    expect((await soundedBy(json)).sort()).toEqual(listed.sort());
  });

  // The play picks the sounds of the notes itself, off the notes it judges, so the rules have to agree on any chart.
  test('on charts of random lines', async () => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const text = [...HEADER, ...randomLines(seed)].join('\n');
      const json = parseChart(text, 'bms');
      const listed = listAutoPlaySounds(resolveChart(json)).map(({ event }) => nameOf(event));
      expect((await soundedBy(json)).sort(), text).toEqual(listed.sort());
    }
  });
});

/** Object lines on sounding, invisible, mine and tempo channels, several of them often at one place of a lane. */
function randomLines(seed: number): string[] {
  let state = seed;
  const below = (limit: number): number => {
    state = (state * 48271) % 0x7fffffff;
    return state % limit;
  };
  const pick = (options: readonly string[]): string => options[below(options.length)]!;
  return Array.from({ length: 10 + below(16) }, () => {
    const channel = pick(['01', '01', '11', '11', '12', '16', '21', '31', '41', '51', '51', '52', 'D1', '08']);
    const values = channel === '08' ? ['00', '02'] : ['00', '00', '01', '02', '03', '04'];
    const objects = Array.from({ length: [1, 2, 3, 4][below(4)]! }, () => pick(values));
    return `#00${1 + below(3)}${channel}:${objects.join('')}`;
  });
}
