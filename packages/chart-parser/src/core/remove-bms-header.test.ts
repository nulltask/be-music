import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { applyBMSHeader, removeBMSHeader } from './bms-headers.ts';
import { END_OBJECT_HEADER_COMMANDS, EXTENSION_HEADER_COMMANDS } from './extension-headers.ts';
import { parseBMS, resolveBMSControlFlowWithDraws } from '../index.ts';

describe('removeBMSHeader', () => {
  const headers = [
    'TITLE SUBTITLE ARTIST GENRE COMMENT STAGEFILE BACKBMP BANNER PREVIEW PLAYLEVEL RANK TOTAL DIFFICULTY',
    'BPM LNTYPE LNMODE LNOBJ VOLWAV DEFEXRANK 4K 6K 8K PLAYER PATH_WAV BASEBPM STP OPTION WAVCMD POORBGA',
    'VIDEOFILE VIDEOF/S VIDEODLY VIDEOCOLORS MOVIE CHARFILE MIDIFILE MATERIALS DIVIDEPROP CHARSET MAKER WAV02 BMP02 BPM02 EXBPM02 STOP02',
    'TEXT02 SONG02 EXRANK02 ARGB02 CHANGEOPTION02 EXWAV02 EXBMP02 BGA02 SCROLL02 SPEED02 SWBGA02',
    ...EXTENSION_HEADER_COMMANDS.map(([command]) => command),
    ...END_OBJECT_HEADER_COMMANDS.map(([command]) => command),
  ].flatMap((commands) => commands.split(' '));

  test.each(headers)('takes every #%s line out and leaves the rest of the chart', (header) => {
    const json = createEmptyJSON('bms');
    for (const other of headers) {
      // The key modes share one field, and #EXBPMxx is another name of #BPMxx.
      if (other !== header && !/^[468]K$/.test(other) && !/^(?:EX)?BPM02$/.test(other))
        applyBMSHeader(json, other, '7');
    }
    const without = structuredClone(json);
    applyBMSHeader(json, header, '5');
    applyBMSHeader(json, header, '6');
    expect(json).not.toEqual(without);
    // A later #WAVxx replaces the #EXWAVxx of its slot, which it no longer does once either is gone.
    if (/^(?:EX)?WAV02$/.test(header)) delete without.bms.exWAVOverridden;

    removeBMSHeader(json, header.toLowerCase());
    expect(json).toEqual(without);
  });

  test('keeps the slots and the key mode that other headers set', () => {
    const json = createEmptyJSON('bms');
    json.idBase = 62;
    for (const [header, value] of [
      ['WAV0a', 'kick.wav'],
      ['WAV0A', 'snare.wav'],
      ['8K', ''],
    ] as const) {
      applyBMSHeader(json, header, value);
    }
    for (const header of ['wav0a', '4K', 'BASE', 'BANNER']) removeBMSHeader(json, header);
    expect(json.resources.wav).toEqual({ '0A': 'snare.wav' });
    expect(json).toMatchObject({ idBase: 62, bms: { keyMode: 8 } });
  });

  test('lets an #EXWAVxx sound again once the #WAVxx that replaced it is gone', () => {
    const json = createEmptyJSON('bms');
    for (const slot of ['01', '02']) {
      applyBMSHeader(json, `EXWAV${slot}`, 'p 0 a.wav');
      applyBMSHeader(json, `WAV${slot}`, 'b.wav');
    }
    expect(json.bms.exWAVOverridden).toEqual(['01', '02']);
    removeBMSHeader(json, 'WAV01');
    expect(json.bms.exWAVOverridden).toEqual(['02']);
    expect(json.bms.exWAV).toHaveProperty('01');
  });

  test('takes out a header that metadata.extras holds next to its own field', () => {
    const json = createEmptyJSON('bms');
    json.metadata.banner = 'old.png';
    json.metadata.extras = { BANNER: '', BASE: '62', MAKER: 'someone' };
    removeBMSHeader(json, 'BANNER');
    removeBMSHeader(json, 'BASE');
    expect(json.metadata).toEqual({ bpm: 130, extras: { MAKER: 'someone' } });
  });
});

describe('#OPTION lines of a chart that has one inside control flow', () => {
  const chart = (...lines: string[]) => parseBMS(['#BPM 120', ...lines, '#00111:01'].join('\n'));
  const branch = ['#RANDOM 2', '#IF 1', '#OPTION 774:B', '#ENDIF', '#ENDRANDOM'];
  const played = (json: BeMusicJSON, value: number) =>
    resolveBMSControlFlowWithDraws(json, [{ command: 'RANDOM', range: 2, value }]).bms.options;

  test.each([
    ['with one outside it', ['#OPTION 774:A', ...branch], ['774:A', '774:C'], ['774:A', '774:B', '774:C']],
    ['with one after it', [...branch, '#OPTION 774:A'], ['774:A', '774:C'], ['774:B', '774:A', '774:C']],
    ['with none outside it', branch, ['774:C'], ['774:B', '774:C']],
  ])('a new one follows the others, %s', (_name, lines, skipped, taken) => {
    const json = chart(...lines);
    applyBMSHeader(json, 'option', '774:C');
    expect(json).toEqual({ ...chart(...lines, '#OPTION 774:C'), preservation: json.preservation });
    expect(played(json, 2)).toEqual(skipped);
    expect(played(json, 1)).toEqual(taken);
  });

  test('a new one stays out of a branch that is never closed', () => {
    const json = chart('#OPTION 774:A', '#RANDOM 2', '#IF 1', '#OPTION 774:B', '#ENDRANDOM');
    applyBMSHeader(json, 'OPTION', '774:C');
    expect(played(json, 2)).toEqual(['774:A', '774:C']);
    expect(played(json, 1)).toEqual(['774:A', '774:C', '774:B']);
  });

  test('removal takes out those outside the branches', () => {
    const json = chart('#OPTION 774:A', ...branch, '#OPTION 774:D');
    removeBMSHeader(json, 'option');
    expect(json).toEqual({ ...chart(...branch), preservation: json.preservation });
    // Another one still goes with those that are left.
    applyBMSHeader(json, 'OPTION', '774:C');
    expect(played(json, 1)).toEqual(['774:B', '774:C']);
  });

  test('removal of the only ones leaves the chart as one without them', () => {
    const plain = ['#RANDOM 2', '#IF 1', '#TITLE B', '#ENDIF', '#ENDRANDOM'];
    const json = chart('#OPTION 774:A', ...plain);
    removeBMSHeader(json, 'OPTION');
    expect(json).toEqual({ ...chart(...plain), preservation: json.preservation });
    applyBMSHeader(json, 'OPTION', '774:C');
    expect(played(json, 2)).toEqual(['774:C']);
  });
});
