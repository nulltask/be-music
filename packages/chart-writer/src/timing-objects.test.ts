import { parseBMS } from '@be-music/chart-parser/core';
import { expect, test } from 'vite-plus/test';
import { stringifyBMS } from './index.ts';

/* BPM, STOP, SCROLL and SPEED objects in a written BMS file. */

const DEFINITIONS = [
  '#BPM 240',
  '#BPM01 120',
  '#BPM02 480',
  '#STOP01 192',
  '#STOP02 384',
  '#SCROLL01 0.5',
  '#SPEED01 0.5',
];

test.each(['03', '08', '09', 'SC', 'SP'])('an edited value of a %s object is written', (channel) => {
  const json = parseBMS([...DEFINITIONS, `#002${channel}:01`].join('\n'));
  json.events.find((event) => event.channel === channel)!.value = '02';
  const lines = stringifyBMS(json).split('\n');
  expect(lines.filter((line) => line.startsWith(`#002${channel}:`))).toEqual([`#002${channel}:02`]);
});
