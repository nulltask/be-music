import { describe, expect, test } from 'vite-plus/test';
import { parseBmson, parseChart } from '@be-music/chart-parser';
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

test('a chart read back from its Be-Music JSON keeps the branches, so an edited one writes each only once', () => {
  const source = parseBmson(
    JSON.stringify({
      version: '1.0.0',
      info: { title: 'T', init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' },
      sound_channels: [{ name: 'kick.wav', notes: [{ x: 1, y: 0, l: 0, c: false }] }],
      conditional_blocks: CONDITIONAL_BLOCKS,
    }),
  );
  const again = parseChart(JSON.stringify(source), 'json');
  expect(again.bmson.conditional).toEqual(source.bmson.conditional);
  expect(again.events).toEqual(source.events);
  again.bmson.info.title = 'Edited';
  const output = JSON.parse(stringifyBmson(again));
  expect(output.info.title).toBe('Edited');
  expect(output.conditional_blocks).toEqual(CONDITIONAL_BLOCKS);
  expect(output.sound_channels.map((channel: { name: string }) => channel.name)).toEqual(['kick.wav']);
});

test('changing resolution moves the KaleidBeat fields of the document as those of a branch', () => {
  const fields = {
    text_events: [{ y: 960, text: 'start' }],
    judge_rank_events: [{ y: 480, judge_rank: 80 }],
    speed_events: [{ y: 1440, rate: 2 }],
    dummy_notes: [{ x: 1, y: 960, l: 120 }],
    dummy_mine_notes: [{ x: 2, y: 960 }],
    potion_notes: [{ x: 3, y: 1200, recovery: 4 }],
    dummy_potion_notes: [{ x: 4, y: 1200, recovery: 4 }],
    free_zone_channels: [{ name: 'free.wav', notes: [{ x: 8, y: 1920, l: 480 }] }],
    vendor: { y: 42 },
  };
  const source = parseBmson(
    JSON.stringify({
      version: '1.0.0',
      info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' },
      sound_channels: [{ name: 'kick.wav', notes: [{ x: 1, y: 240, l: 0, c: false }] }],
      ...fields,
    }),
  );
  const output = JSON.parse(stringifyBmson(source, { resolution: 120 }));
  expect(output).toMatchObject({
    sound_channels: [{ name: 'kick.wav', notes: [{ y: 120 }] }],
    text_events: [{ y: 480, text: 'start' }],
    judge_rank_events: [{ y: 240, judge_rank: 80 }],
    speed_events: [{ y: 720, rate: 2 }],
    dummy_notes: [{ x: 1, y: 480, l: 60 }],
    dummy_mine_notes: [{ x: 2, y: 480 }],
    potion_notes: [{ x: 3, y: 600, recovery: 4 }],
    dummy_potion_notes: [{ x: 4, y: 600, recovery: 4 }],
    free_zone_channels: [{ name: 'free.wav', notes: [{ x: 8, y: 960, l: 240 }] }],
    vendor: { y: 42 },
  });
  // Every object stays where it was in the chart.
  const places = (events: typeof source.events) =>
    events.map(({ measure, channel, position }) => [measure, channel, position[0] / position[1]]);
  expect(places(parseBmson(JSON.stringify(output)).events)).toEqual(places(source.events));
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
