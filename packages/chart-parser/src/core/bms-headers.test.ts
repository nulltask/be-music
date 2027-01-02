import { createEmptyJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { parseBMS } from '../index.ts';
import {
  applyBMSHeader,
  listObjectLinesOutsideControlFlow,
  listPlacesOutsideControlFlow,
  pushHeaderLine,
  removeBMSHeader,
  resolveHeaderDefinitionKey,
} from './bms-headers.ts';

describe('listPlacesOutsideControlFlow', () => {
  const places = (...lines: string[]): boolean[] =>
    listPlacesOutsideControlFlow(parseBMS(lines.join('\n')).bms.controlFlow);

  test('tells the places above, between and below the branches', () => {
    expect(places()).toEqual([true]);
    expect(places('#RANDOM 2', '#IF 1', '#ENDIF', '#ENDRANDOM', '#SWITCH 1', '#ENDSW')).toEqual([
      true,
      false,
      false,
      false,
      true,
      false,
      true,
    ]);
  });

  test('has none below a branch that is never closed', () => {
    expect(places('#RANDOM 2', '#IF 1', '#ENDIF')).toEqual([true, false, false, false]);
  });
});

describe('resolveHeaderDefinitionKey', () => {
  test('keys a plain header by its command and an indexed header by its normalized object key', () => {
    expect(resolveHeaderDefinitionKey('TITLE', 'title', 36)).toBe('TITLE');
    expect(resolveHeaderDefinitionKey('WAV0A', 'wav0a', 36)).toBe('WAV0A');
    expect(resolveHeaderDefinitionKey('WAV0A', 'WAV0a', 62)).toBe('WAV0a');
  });

  test('leaves the repeatable headers unkeyed', () => {
    for (const command of ['STP', 'WAVCMD', 'OPTION']) {
      expect(resolveHeaderDefinitionKey(command, command, 36)).toBeUndefined();
    }
  });
});

test('applyBMSHeader sets a header in the field the parser keeps it in', () => {
  const json = createEmptyJSON('bms');
  json.idBase = 62;
  for (const [header, value] of [
    ['volwav', '80'],
    ['LNTYPE', '2'],
    ['wav0a', 'kick.wav'],
    ['EXBPM01', '180'],
    ['maker', 'someone'],
    ['VOLWAV', 'loud'],
  ] as const) {
    applyBMSHeader(json, header, value);
  }
  expect(json.bms).toMatchObject({ volWAV: 80, lnType: 2 });
  expect(json.resources.wav).toEqual({ '0a': 'kick.wav' });
  expect(json.resources.bpm).toEqual({ '01': 180 });
  expect(json.metadata.extras).toEqual({ MAKER: 'someone' });
});

test('removeBMSHeader takes #RANK and #TOTAL away with their units', () => {
  const json = parseBMS(['#RANK 3', '#TOTAL 300', '#PREVIEW a.ogg', '#TITLE Song'].join('\n'));
  for (const header of ['RANK', 'TOTAL', 'PREVIEW']) removeBMSHeader(json, header);
  expect(json.metadata).toEqual(parseBMS('#TITLE Song').metadata);
});

test('listObjectLinesOutsideControlFlow lists the object lines no branch holds, in file order', () => {
  const lines = ['#00111:01', '#RANDOM 2', '#00112:01', '#IF 1', '#00113:01', '#ENDIF', '#ENDRANDOM', '#00114:01'];
  const { sourceLines } = parseBMS(['#TITLE Song', ...lines].join('\n')).preservation.bms;
  expect(sourceLines.filter(({ kind }) => kind === 'object')).toHaveLength(4);
  const channels = listObjectLinesOutsideControlFlow(sourceLines).map(({ channel }) => channel);
  expect(channels).toEqual(['11', '14']);
});

describe('a header with an empty value', () => {
  test('clears the earlier title, artist or image, as in LR2', () => {
    const headers = ['TITLE', 'SUBTITLE', 'ARTIST', 'GENRE', 'COMMENT', 'STAGEFILE', 'BACKBMP', 'BANNER'];
    const { metadata } = parseBMS(headers.flatMap((header) => [`#${header} before`, `#${header}`]).join('\n'));
    const { title, subtitle, artist, genre, comment, stageFile, backBMP, banner } = metadata;
    expect([title, subtitle, artist, genre, comment, stageFile, backBMP, banner]).toEqual(headers.map(() => ''));
  });

  test('leaves any other definition as it was', () => {
    const lines = ['#PREVIEW a.ogg', '#WAV01 a.wav', '#BPM 150', '#PLAYLEVEL 7', '#MAKER someone'];
    const json = parseBMS([...lines, ...lines.map((line) => line.split(' ')[0]!)].join('\n'));
    expect(json.metadata.preview).toBe('a.ogg');
    expect(json.resources.wav).toEqual({ '01': 'a.wav' });
    expect(json.metadata).toMatchObject({ bpm: 150, playLevel: 7, extras: { MAKER: 'someone' } });
  });
});

describe('pushHeaderLine', () => {
  test('applies plain and indexed headers to the chart', () => {
    const json = createEmptyJSON('bms');
    pushHeaderLine(json, 'TITLE', 'TITLE', 'Song', 36);
    pushHeaderLine(json, 'WAV0A', 'wav0a', 'kick.wav', 36);
    pushHeaderLine(json, 'BPM01', 'BPM01', '180.5', 36);
    expect(json.metadata.title).toBe('Song');
    expect(json.resources.wav).toEqual({ '0A': 'kick.wav' });
    expect(json.resources.bpm).toEqual({ '01': 180.5 });
  });

  test('keeps a positive #STOPxx over a later zero or negative one, as LR2 does', () => {
    const json = createEmptyJSON('bms');
    pushHeaderLine(json, 'STOP01', 'STOP01', '96', 36);
    pushHeaderLine(json, 'STOP01', 'STOP01', '-5', 36);
    pushHeaderLine(json, 'STOP01', 'STOP01', '0', 36);
    pushHeaderLine(json, 'STOP02', 'STOP02', '-5', 36);
    pushHeaderLine(json, 'STOP02', 'STOP02', '48', 36);
    pushHeaderLine(json, 'STOP03', 'STOP03', '-5', 36);
    pushHeaderLine(json, 'STOP03', 'STOP03', '0', 36);
    pushHeaderLine(json, 'STOP01', 'STOP01', '0.5', 36);
    pushHeaderLine(json, 'STOP04', 'STOP04', '47.9', 36);
    pushHeaderLine(json, 'STOP05', 'STOP05', '4294967295', 36);
    expect(json.resources.stop).toEqual({ '01': 96, '02': 48, '03': 0, '04': 47, '05': 2147483647 });
  });

  test('keeps a base-62 object key in its authored case', () => {
    const json = createEmptyJSON('bms');
    pushHeaderLine(json, 'WAV0A', 'WAV0a', 'snare.wav', 62);
    expect(json.resources.wav).toEqual({ '0a': 'snare.wav' });
  });
});

describe('a #BPMxx that is no number', () => {
  test.each(['#BPM01 fast', '#BPM01', '#BPM01 -', '#BPM01 Infinity'])('%s is 0, as in LR2', (line) => {
    expect(parseBMS(line).resources.bpm).toEqual({ '01': 0 });
    expect(parseBMS(`#BPM01 240\n${line}`).resources.bpm).toEqual({ '01': 0 });
    expect(parseBMS(`${line}\n#BPM01 240`).resources.bpm).toEqual({ '01': 240 });
  });

  test('keeps the number a value starts with', () => {
    expect(parseBMS('#BPM01 180fast').resources.bpm).toEqual({ '01': 180 });
  });
});
