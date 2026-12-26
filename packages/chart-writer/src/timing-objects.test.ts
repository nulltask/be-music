import { resolveChart } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { parseBMS, resolveBMSControlFlow } from '@be-music/chart-parser/core';
import { describe, expect, test } from 'vite-plus/test';
import { stringifyBMS } from './index.ts';

/* BPM, STOP, SCROLL and SPEED objects in a written BMS file: of several at one position the later line counts. */

const DEFINITIONS = [
  '#BPM 240',
  '#WAV01 a.wav',
  '#BPM01 120',
  '#BPM02 480',
  '#STOP01 192',
  '#STOP02 384',
  '#SCROLL01 0.5',
  '#SCROLL02 2',
  '#SPEED01 0.5',
  '#SPEED02 2',
  '#00411:01',
];
const CHANNELS = ['03', '08', '09', 'SC', 'SP'] as const;

const parse = (lines: readonly string[]): BeMusicJSON => parseBMS([...DEFINITIONS, ...lines].join('\n'));
const objectLines = (text: string, channel: string): string[] =>
  text.split('\n').filter((line) => line.startsWith(`#002${channel}:`));

/** What counts at each beat: the timelines hold the objects that another one there replaces too. */
const timingOf = (json: BeMusicJSON) => {
  const { timing, scroll, speed } = resolveChart(resolveBMSControlFlow(json));
  const last = (points: ReadonlyArray<{ beat: number; speed: number }>) =>
    new Map(points.map((point) => [point.beat, point.speed]));
  return [timing.tempoPoints, timing.stopPoints, last(scroll), last(speed)];
};

test.each(CHANNELS)('an edited value of a %s object is written', (channel) => {
  const json = parse([`#002${channel}:01`]);
  json.events.find((event) => event.channel === channel)!.value = '02';
  expect(objectLines(stringifyBMS(json), channel)).toEqual([`#002${channel}:02`]);
});

describe.each(CHANNELS)('a %s object at the position of one in a branch', (channel) => {
  const own = `#002${channel}:01`;
  const shared = `#002${channel}:02`;
  const branch = ['#RANDOM 1', '#IF 1', own, `#003${channel}:01`, '#ENDIF', '#ENDRANDOM'];

  test.each([
    ['after', [...branch, shared], [shared]],
    ['before', [shared, ...branch], [shared, own]],
  ] as const)('keeps its place %s the branch when an edited chart is written', (_side, lines, written) => {
    const json = parse(lines);
    // Without the edit the lines are written as they were.
    expect(stringifyBMS(json).split('\n')).toEqual([...DEFINITIONS, ...lines]);
    json.metadata.title = 'Edited';
    const output = stringifyBMS(json);
    expect(objectLines(output, channel)).toEqual(written);
    expect(output).toContain(`#003${channel}:01`);
    expect(timingOf(parseBMS(output))).toEqual(timingOf(json));
  });
});
