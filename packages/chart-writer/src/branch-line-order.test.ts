import { computePlayFingerprint, drawRandomOutcomes, listWAVDeclarations, resolveChart } from '@be-music/chart-model';
import { parseBMS, resolveBMSControlFlowWithDraws } from '@be-music/chart-parser/core';
import { cloneJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { stringifyBMS } from './index.ts';

/*
 * Which of two lines counts depends on their order in the file, also when one is in a branch. An edited chart is written
 * with its lines outside control flow in another place, and has to play the same.
 */

const HEADERS = [
  '#TITLE t',
  '#BPM 120',
  '#LNOBJ ZZ',
  '#WAV01 a.wav',
  '#WAV02 b.wav',
  '#WAV03 c.wav',
  '#BPM01 240',
  '#BPM02 60',
  '#BPM03 -120',
  '#STOP01 48',
  '#STOP02 96',
  '#STOP03 192',
  '#SCROLL01 0.5',
  '#SCROLL02 2',
  '#SCROLL03 4',
  '#SPEED01 0.5',
  '#SPEED02 2',
  '#SPEED03 4',
  '#00312:01',
];

const read = (lines: readonly string[]): BeMusicJSON => parseBMS([...HEADERS, ...lines].join('\n'));
const block = (...lines: string[]): string[] => ['#RANDOM 2', '#IF 1', ...lines, '#ENDIF', '#ENDRANDOM'];
const dataLines = (text: string, place: string): string[] =>
  text.split('\n').filter((line) => line.startsWith(`#${place}:`));

/** What a play of the chart hears, sees and judges, by the outcome of its draws: the branch taken, and not taken. */
const plays = (json: BeMusicJSON) =>
  [0, 0.99].map((draw) => {
    const drawn = resolveBMSControlFlowWithDraws(
      json,
      drawRandomOutcomes(json, () => draw),
    );
    const { notes, mines, sampleTriggers, timing, scroll, speed } = resolveChart(drawn);
    return {
      fingerprint: computePlayFingerprint(drawn, { chartPath: 'chart.bms' }),
      notes: notes.map(({ kind, channel, beat, endBeat, seconds, event }) => [
        kind,
        channel,
        beat,
        endBeat,
        seconds,
        event.value,
      ]),
      mines: mines.map(({ channel, beat, damage }) => [channel, beat, damage]),
      sounds: sampleTriggers.map(({ seconds, event }) => [seconds, event.value]),
      tempo: timing.tempoPoints,
      stops: timing.stopPoints,
      reversal: timing.reversal,
      scroll,
      speed,
    };
  });

/** The ways a chart's lines are written in another place than they had. */
const EDITS: ReadonlyArray<readonly [name: string, edit: (json: BeMusicJSON) => BeMusicJSON]> = [
  ['a header', (json) => ({ ...json, metadata: { ...json.metadata, title: 'edited' } })],
  [
    'a note',
    (json) => {
      json.events.find(({ channel }) => channel === '12')!.channel = '13';
      return json;
    },
  ],
  [
    'a chart without its source lines',
    (json) => {
      json.preservation.bms.sourceLines = [];
      return json;
    },
  ],
];

describe.each(EDITS)('with %s edited, a line outside the branches keeps its place', (_name, edit) => {
  const written = (json: BeMusicJSON): BeMusicJSON => parseBMS(stringifyBMS(json));

  describe.each([
    ['note', '11', '0100', '0200', '03'],
    ['long note end', '11', '0002', '01ZZ', '03'],
    ['mine', 'D1', '0100', '0200', '03'],
    ['BPM', '03', '7800', 'F000', '3C'],
    ['#BPMxx', '08', '0100', '0200', '03'],
    ['STOP', '09', '0100', '0200', '03'],
    ['SCROLL', 'SC', '0100', '0200', '03'],
    ['SPEED', 'SP', '0100', '0200', '03'],
    ['measure length', '02', '0.5', '0.75', '1'],
  ])('%s', (_kind, channel, first, second, own) => {
    const branches = [block(`#001${channel}:${first}`), block(`#001${channel}:${second}`)];
    const line = `#001${channel}:${own}`;

    test.each([
      ['above', [line, ...branches[0]!, ...branches[1]!]],
      ['between', [...branches[0]!, line, ...branches[1]!]],
      ['below', [...branches[0]!, ...branches[1]!, line]],
      ['above and below', [line, ...branches[0]!, ...branches[1]!, `#001${channel}:${first}`]],
      ['below a nested block, inside which it cannot go', [...block(...branches[0]!, ...branches[1]!), line]],
      ['above a block that never ends', [line, '#RANDOM 2', '#IF 1', `#001${channel}:${first}`]],
    ])('%s', (_place, lines) => {
      const json = edit(read(lines));
      expect(plays(written(json))).toEqual(plays(json));
    });
  });
});

test('every line of a branch is written, whether or not it counts', () => {
  const lines = [...block('#00111:02', '#00202:0.5', '#00308:01'), '#00111:01', '#00202:2', '#00308:02'];
  const json = read(lines);
  json.metadata.title = 'edited';
  const text = stringifyBMS(json);
  expect(dataLines(text, '00111')).toEqual(['#00111:02', '#00111:01']);
  expect(dataLines(text, '00202')).toEqual(['#00202:0.5', '#00202:2']);
  expect(dataLines(text, '00308')).toEqual(['#00308:01', '#00308:02']);
});

test('lines no branch line shares a measure and channel with stay in their own sections', () => {
  const json = read([...block('#00111:02'), '#00113:01', '#00202:2']);
  json.metadata.title = 'edited';
  const text = stringifyBMS(json);
  expect(text.indexOf('#00113:01')).toBeLessThan(text.indexOf('CONTROL FLOW'));
  expect(text.indexOf('#00202:2')).toBeLessThan(text.indexOf('OBJECT DATA'));
});

test('a note moved to where a branch has one counts over it, as in the edited chart', () => {
  const json = read([...block('#00111:02'), '#00113:01', '#00113:03']);
  const moved = cloneJSON(json);
  for (const event of moved.events) if (event.channel === '13') event.channel = '11';
  expect(plays(parseBMS(stringifyBMS(moved)))).toEqual(plays(moved));
});

describe('the #WAVxx lines, by whose order LR2 groups the sounds', () => {
  const sounds = (json: BeMusicJSON): string[] => {
    const drawn = resolveBMSControlFlowWithDraws(
      json,
      drawRandomOutcomes(json, () => 0),
    );
    return listWAVDeclarations(drawn).map(({ id, path }) => `${id} ${path}`);
  };

  test.each([
    ['between two lines', ['#WAV0A a', ...block('#WAV0C c'), '#WAV0B b'], ['0A a', '0C c', '0B b']],
    ['above the line that overrides it', [...block('#WAV0A a'), '#WAV0A b'], ['0A a', '0A b']],
    ['below the line it overrides', ['#WAV0A a', ...block('#WAV0A b')], ['0A a', '0A b']],
  ])('keep one of a branch %s', (_place, lines, expected) => {
    const json = parseBMS(['#BPM 120', ...lines, '#00111:0A0B0C'].join('\n'));
    json.metadata.title = 'edited';
    expect(sounds(json)).toEqual(expected);
    expect(sounds(parseBMS(stringifyBMS(json)))).toEqual(expected);
  });

  test('keep an #EXWAVxx line below the #WAVxx line of its slot it wins over', () => {
    const lines = [...block('#WAV0A a'), '#WAV0A b', '#EXWAV0A vf 0,0,44100 c.wav'];
    const json = parseBMS(['#BPM 120', ...lines, '#00111:0A'].join('\n'));
    json.metadata.title = 'edited';
    const back = parseBMS(stringifyBMS(json));
    expect(sounds(back)).toEqual(['0A a', '0A b']);
    expect(back.bms.exWAVOverridden).toEqual(json.bms.exWAVOverridden);
  });
});
