import { createEmptyJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { applyBMSHeader, pushHeaderLine, removeBMSHeader, resolveHeaderDefinitionKey } from './bms-headers.ts';
import { END_OBJECT_HEADER_COMMANDS, EXTENSION_HEADER_COMMANDS } from './extension-headers.ts';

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
  json.bms.base = 62;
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

describe('removeBMSHeader', () => {
  const headers = [
    'TITLE SUBTITLE ARTIST GENRE COMMENT STAGEFILE BACKBMP BANNER PREVIEW PLAYLEVEL RANK TOTAL DIFFICULTY',
    'BPM LNTYPE LNMODE LNOBJ VOLWAV DEFEXRANK 4K 6K 8K PLAYER PATH_WAV BASEBPM STP OPTION WAVCMD POORBGA',
    'VIDEOFILE CHARFILE MIDIFILE MATERIALS DIVIDEPROP CHARSET MAKER WAV02 BMP02 BPM02 EXBPM02 STOP02',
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
    json.bms.base = 62;
    for (const [header, value] of [
      ['WAV0a', 'kick.wav'],
      ['WAV0A', 'snare.wav'],
      ['8K', ''],
    ] as const) {
      applyBMSHeader(json, header, value);
    }
    for (const header of ['wav0a', '4K', 'BASE', 'BANNER']) removeBMSHeader(json, header);
    expect(json.resources.wav).toEqual({ '0A': 'snare.wav' });
    expect(json.bms).toMatchObject({ base: 62, keyMode: 8 });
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
