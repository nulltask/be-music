import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { parseJSONDocument } from './bms-json-document.ts';
import {
  applyExtensionHeaderLine,
  hasExtensionHeaderValue,
  isExtensionHeaderCommand,
  isRepeatableExtensionHeaderCommand,
  EXTENSION_HEADER_COMMANDS,
  END_OBJECT_HEADER_COMMANDS,
  normalizeExtensionHeaders,
} from './extension-headers.ts';
import { parseBMS } from './parser.ts';

/** The fields of the module a parsed chart holds, as they are. */
const headers = (json: BeMusicJSON) => normalizeExtensionHeaders(json.bms, 62);

describe('KaleidBeat headers', () => {
  test('keeps every single-value header in bms', () => {
    const lines = EXTENSION_HEADER_COMMANDS.map(([command], index) => `#${command} value${index}`);
    const json = parseBMS(lines.join('\n'));
    expect(headers(json)).toEqual(
      Object.fromEntries(EXTENSION_HEADER_COMMANDS.map(([, field], index) => [field, `value${index}`])),
    );
    expect(json.metadata.extras).toEqual({});
  });

  test('reads the documented spellings', () => {
    const json = parseBMS(
      [
        '#LoadingFile loading.gif',
        '#READYFILE ready.wav',
        '#DECIDEFILE decide.wav',
        '#PLAYSTOPFILE stop.wav',
        '#RESULTFILE result.wav',
        '#RESULTCLEARFILE clear.wav',
        '#RESULTFAILFILE fail.wav',
        '#RESULTFIRSTFILE first.wav',
        '#SONGSOUNDMODE MIX',
        '#BGAOVERFLOW Y',
        '#TARGETHASH 0123abcd',
      ].join('\n'),
    );
    expect(headers(json)).toEqual({
      loadingFile: 'loading.gif',
      readyFile: 'ready.wav',
      decideFile: 'decide.wav',
      playStopFile: 'stop.wav',
      resultFile: 'result.wav',
      resultClearFile: 'clear.wav',
      resultFailFile: 'fail.wav',
      resultFirstFile: 'first.wav',
      songSoundMode: 'MIX',
      bgaOverflow: 'Y',
      targetHash: '0123abcd',
    });
  });

  test('a later single-value line replaces an earlier one', () => {
    expect(headers(parseBMS('#READYFILE a.wav\n#READYFILE b.wav'))).toEqual({ readyFile: 'b.wav' });
  });

  test('#CNOBJ, #HCNOBJ and #HLNOBJ lines add up, as normalized object ids', () => {
    const json = parseBMS('#CNOBJ zy\n#CNOBJ ZZ\n#HCNOBJ 0x\n#HLNOBJ 0w');
    expect(headers(json)).toEqual({ cnObjs: ['ZY', 'ZZ'], hcnObjs: ['0X'], hlnObjs: ['0W'] });
    expect(END_OBJECT_HEADER_COMMANDS.map(([command]) => command)).toEqual(['CNOBJ', 'HCNOBJ', 'HLNOBJ']);
  });

  test('keeps the case of base-62 object ids', () => {
    expect(headers(parseBMS('#BASE 62\n#CNOBJ zy'))).toEqual({ cnObjs: ['zy'] });
  });

  test('#MAKER stays an ordinary extra header, as #SUBARTIST does', () => {
    const json = parseBMS('#MAKER someone');
    expect(json.metadata.extras).toEqual({ MAKER: 'someone' });
    expect(headers(json)).toEqual({});
  });

  test('a chart without these headers has none of the fields', () => {
    expect(headers(parseBMS('#TITLE t\n#LNOBJ ZZ'))).toEqual({});
  });
});

describe('applyExtensionHeaderLine', () => {
  test('reports whether the command is a KaleidBeat header and ignores an empty value', () => {
    const json = createEmptyJSON('bms');
    expect(applyExtensionHeaderLine(json, 'TITLE', 'x', 36)).toBe(false);
    expect(applyExtensionHeaderLine(json, 'READYFILE', '', 36)).toBe(true);
    expect(applyExtensionHeaderLine(json, 'CNOBJ', '', 36)).toBe(true);
    expect(headers(json)).toEqual({});
    expect(hasExtensionHeaderValue(json, 'READYFILE')).toBe(false);
    expect(applyExtensionHeaderLine(json, 'READYFILE', 'r.wav', 36)).toBe(true);
    expect(hasExtensionHeaderValue(json, 'READYFILE')).toBe(true);
    expect(hasExtensionHeaderValue(json, 'TITLE')).toBe(false);
  });

  test('classifies the commands', () => {
    expect(isExtensionHeaderCommand('SONGSOUNDMODE')).toBe(true);
    expect(isExtensionHeaderCommand('HLNOBJ')).toBe(true);
    expect(isExtensionHeaderCommand('LNOBJ')).toBe(false);
    expect(isRepeatableExtensionHeaderCommand('HLNOBJ')).toBe(true);
    expect(isRepeatableExtensionHeaderCommand('SONGSOUNDMODE')).toBe(false);
  });
});

describe('normalizeExtensionHeaders', () => {
  test('keeps the known, well-formed fields and drops the rest', () => {
    expect(
      normalizeExtensionHeaders(
        { bmd: true, cnObjs: ['zz', 1, ''], hcnObjs: 'ZZ', readyFile: 'r.wav', resultFile: 3, unknown: 'x' },
        36,
      ),
    ).toEqual({ bmd: true, cnObjs: ['ZZ'], readyFile: 'r.wav' });
  });

  test('returns nothing when nothing remains', () => {
    expect(normalizeExtensionHeaders({ bmd: false, cnObjs: [] }, 36)).toEqual({});
    expect(normalizeExtensionHeaders(undefined, 36)).toEqual({});
    expect(normalizeExtensionHeaders(['x'], 36)).toEqual({});
  });
});

describe('Be-Music JSON with KaleidBeat headers', () => {
  test('reads the fields back', () => {
    const json = parseJSONDocument({
      sourceFormat: 'bms',
      bms: { hlnObjs: ['zz'], targetHash: 'ab' },
    } as never);
    expect(headers(json)).toEqual({ hlnObjs: ['ZZ'], targetHash: 'ab' });
  });

  test('moves headers an older document left in metadata.extras, field by field', () => {
    const json = parseJSONDocument({
      sourceFormat: 'bms',
      metadata: { extras: { READYFILE: 'old.wav', DECIDEFILE: 'decide.wav', CNOBJ: 'zz', MAKER: 'm' } },
      bms: { readyFile: 'new.wav' },
    } as never);
    expect(headers(json)).toEqual({ readyFile: 'new.wav', decideFile: 'decide.wav', cnObjs: ['ZZ'] });
    expect(json.metadata.extras).toEqual({ MAKER: 'm' });
  });
});

describe('#4K / #6K / #8K', () => {
  test('reads the UE-style header', () => {
    expect(parseBMS('#6K\n#8k').bms.keyMode).toBe(8);
  });
  test('reads the key mode, in either case and with or without a value', () => {
    expect(parseBMS('#4K\n#00111:01').bms.keyMode).toBe(4);
    expect(parseBMS('#6k\n#00111:01').bms.keyMode).toBe(6);
    expect(parseBMS('#4K 1').bms.keyMode).toBe(4);
    expect(parseBMS('#00111:01').bms.keyMode).toBeUndefined();
  });

  test.each([
    ['#4K', '#6K'],
    ['#6K', '#4K'],
  ])('4K takes priority for %s then %s', (first, second) => {
    const json = parseBMS([first, second, '#WAV01 a.wav', '#00111:01'].join('\n'));
    expect(json.bms.keyMode).toBe(4);
    expect(json.events).toMatchObject([{ measure: 1, channel: '11', value: '01' }]);
    expect(json.metadata.extras).toEqual({});
  });

  test('Be-Music JSON keeps the key mode and the prepared role of channel 26, and drops malformed ones', () => {
    const reread = (bms: object) => {
      const json = parseBMS('#8K\n#00111:01');
      return parseJSONDocument({ ...json, bms: { ...json.bms, ...bms } }).bms;
    };
    expect(reread({})).toMatchObject({ keyMode: 8 });
    expect(reread({ channel26Role: 'scratch' })).toMatchObject({ keyMode: 8, channel26Role: 'scratch' });
    expect(reread({ channel26Role: 'pedal' })).toMatchObject({ channel26Role: 'pedal' });
    const malformed = reread({ keyMode: 5, channel26Role: 'key' });
    expect(malformed).not.toHaveProperty('keyMode');
    expect(malformed).not.toHaveProperty('channel26Role');
  });

  test('Be-Music JSON keeps the mark of a chart moved behind a blank measure, and drops a malformed one', () => {
    const reread = (openingMeasure: unknown) => {
      const json = parseBMS('#00111:01');
      return parseJSONDocument({ ...json, bms: { ...json.bms, openingMeasure } as typeof json.bms }).bms;
    };
    expect(reread(true).openingMeasure).toBe(true);
    for (const value of [undefined, false, 1, 'true']) expect(reread(value)).not.toHaveProperty('openingMeasure');
  });

  test('other headers that start with a digit are still dropped', () => {
    const json = parseBMS(['#5K', '#4KEYS', '#00111:01'].join('\n'));
    expect(json.bms.keyMode).toBeUndefined();
    expect(json.metadata.extras).toEqual({});
    expect(json.events).toHaveLength(1);
  });
});
