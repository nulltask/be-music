import { describe, expect, test } from 'vite-plus/test';
import { parseBmson } from '@be-music/chart-parser';
import { stringifyBmson } from './index.ts';

const CONDITIONAL_BLOCKS = [
  {
    y: 960,
    branches: [
      { when: 'MISS>=1', sound_channels: [{ name: 'hard.wav', notes: [{ x: 2, y: 960, l: 0, c: false }] }] },
      { default: true, sound_channels: [{ name: 'base.wav', notes: [{ x: 1, y: 960, l: 0, c: false }] }] },
    ],
  },
];

describe('bmson conditional_blocks output', () => {
  test('writes the blocks back as they were, their objects and sounds out of the root fields', () => {
    const source = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { title: 'T', init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' },
        sound_channels: [{ name: 'kick.wav', notes: [{ x: 1, y: 0, l: 0, c: false }] }],
        key_channels: [{ name: 'hidden.wav', notes: [{ x: 3, y: 0 }] }],
        conditional_blocks: CONDITIONAL_BLOCKS,
      }),
    );
    const output = JSON.parse(stringifyBmson(source));
    expect(output.conditional_blocks).toEqual(CONDITIONAL_BLOCKS);
    expect(output.sound_channels.map((channel: { name: string }) => channel.name)).toEqual(['kick.wav']);
    const again = parseBmson(JSON.stringify(output));
    expect(again.events).toEqual(source.events);
    expect(again.bmson.conditional).toEqual(source.bmson.conditional);
  });
});

test('changing resolution moves conditional pulses, durations and note endpoints together', () => {
  const source = parseBmson(
    JSON.stringify({
      version: '1.0.0',
      info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' },
      sound_channels: [],
      conditional_blocks: [
        {
          y: 960,
          branches: [
            {
              default: true,
              bpm_events: [{ y: 960, bpm: 150 }],
              stop_events: [{ y: 1200, duration: 120 }],
              scroll_events: [{ y: 1440, rate: 2 }],
              sound_channels: [{ name: 'note.wav', notes: [{ x: 1, y: 1441, l: 3, c: false }] }],
              dummy_notes: [{ x: 1, y: 960, l: 120 }],
              text_events: [{ y: 960, text: 'start' }],
              vendor: { y: 42 },
            },
          ],
        },
      ],
    }),
  );
  const before = JSON.stringify(source);
  const output = JSON.parse(stringifyBmson(source, { resolution: 120 }));
  expect(output.conditional_blocks[0]).toMatchObject({
    y: 480,
    branches: [
      {
        bpm_events: [{ y: 480, bpm: 150 }],
        stop_events: [{ y: 600, duration: 60 }],
        scroll_events: [{ y: 720, rate: 2 }],
        sound_channels: [{ notes: [{ y: 721, l: 1 }] }],
        dummy_notes: [{ x: 1, y: 480, l: 60 }],
        text_events: [{ y: 480, text: 'start' }],
        vendor: { y: 42 },
      },
    ],
  });
  expect(output.bpm_events).toEqual([]);
  expect(output.stop_events).toEqual([]);
  expect(JSON.stringify(source)).toBe(before);
  expect(() => stringifyBmson(source, { resolution: 1 })).toThrow(RangeError);
});
