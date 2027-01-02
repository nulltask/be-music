import { expect, test } from 'vite-plus/test';
import { cloneJSON } from '@be-music/chart-source';
import { parseBMSBytes, parseChart, resolveBMSControlFlowWithDraws } from '../index.ts';

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

test('byte parsing retains exact CP932 filename prefixes rather than two Unicode characters', () => {
  const bytes = new Uint8Array([
    ...utf8('#TITLE Prefix\r\n#WAV01 '),
    0x82,
    0xa0,
    0x82,
    0xa2,
    ...utf8('.wav\r\n#WAV02 '),
    0x82,
    0xa0,
    0x82,
    0xa4,
    ...utf8('.ogg\r\n#00111:01'),
  ]);
  const chart = parseBMSBytes(bytes);
  expect(chart.resources.wav).toEqual({ '01': 'あい.wav', '02': 'あう.ogg' });
  expect(chart.bms.wavNameBytePrefixes).toEqual({ 'あい.wav': '82a0', 'あう.ogg': '82a0' });
  expect(chart.events[0]!.channel).toBe('11');
});

test('UTF-8 retains its actual first two bytes, including an incomplete multibyte character', () => {
  const chart = parseBMSBytes(utf8('\ufeff#WAV01 あい.wav\n#WAV02 aい.wav\n'));
  expect(chart.bms.wavNameBytePrefixes).toEqual({ 'あい.wav': 'e381', 'aい.wav': '61e3' });
});

test('CR, LF and CRLF preserve paths, a one-byte filename, lowercase headers and subarray offsets', () => {
  const bytes = Uint8Array.from([
    ...utf8('xx#WAV01 '),
    0xb1,
    ...utf8('\r#WAV02 b'),
    0xb2,
    ...utf8('.wav\n#wav03 '),
    0xb3,
    ...utf8('e.wav\r\n#00111:01zz'),
  ]);
  const chart = parseBMSBytes(bytes.subarray(2, bytes.length - 2));
  expect(chart.resources.wav).toEqual({ '01': 'ｱ', '02': 'bｲ.wav', '03': 'ｳe.wav' });
  expect(chart.bms.wavNameBytePrefixes).toEqual({ ｱ: 'b1', 'bｲ.wav': '62b2', 'ｳe.wav': 'b365' });
});

test('a filename after another separator than a space keeps its bytes', () => {
  const chart = parseBMSBytes(Uint8Array.from([...utf8('#WAV01:'), 0xb1, ...utf8('.wav\n#WAVCMD 00 01 50')]));
  expect(chart.resources.wav).toEqual({ '01': 'ｱ.wav' });
  expect(chart.bms.wavNameBytePrefixes).toEqual({ 'ｱ.wav': 'b12e' });
});

test('a name whose text tells its bytes is left out', () => {
  expect(parseBMSBytes(utf8('#WAV01 aa.wav\n#WAV02 b\n#WAV03 c あ.wav')).bms.wavNameBytePrefixes).toBeUndefined();
  const chart = parseBMSBytes(utf8('#WAV01 aa.wav\n#WAV02 あ.wav'));
  expect(chart.bms.wavNameBytePrefixes).toEqual({ 'あ.wav': 'e381' });
});

test('spaces around a name are part of its bytes, and the last line that spells a name decides them', () => {
  expect(parseBMSBytes(utf8('#WAV01  aa.wav\n#WAV02 b ')).bms.wavNameBytePrefixes).toEqual({
    'aa.wav': '2061',
    b: '6220',
  });
  expect(parseBMSBytes(utf8('#WAV01  aa.wav\n#WAV02 aa.wav')).bms.wavNameBytePrefixes).toBeUndefined();
  expect(parseBMSBytes(utf8('#WAV01 aa.wav\n#WAV02  aa.wav')).bms.wavNameBytePrefixes).toEqual({ 'aa.wav': '2061' });
});

test('names cut inside a multibyte character do not run into the next line', () => {
  const bytes = Uint8Array.from([...utf8('#WAV01 '), 0x82, 0xa0, 0x82, 0x0a, ...utf8('#WAV02 '), 0x82, 0xa2, 0x0a]);
  const chart = parseBMSBytes(bytes);
  expect(chart.bms.wavNameBytePrefixes).toEqual({
    [chart.resources.wav['01']!]: '82a0',
    [chart.resources.wav['02']!]: '82a2',
  });
});

test('UTF-16 does not manufacture an original byte-oriented LR2 filename', () => {
  const text = '#WAV01 ab.wav';
  const bytes = new Uint8Array([255, 254, ...Array.from(text).flatMap((character) => [character.charCodeAt(0), 0])]);
  expect(parseBMSBytes(bytes).resources.wav['01']).toBe('ab.wav');
  expect(parseBMSBytes(bytes).bms.wavNameBytePrefixes).toBeUndefined();
});

test('cloning, JSON round trips and selected control-flow resources retain independent original prefixes', () => {
  const chart = parseBMSBytes(utf8('#RANDOM 2\n#IF 1\n#WAV01 aあ.wav\n#ELSE\n#WAV01 bあ.wav\n#ENDIF\n#ENDRANDOM'));
  const copied = cloneJSON(chart);
  copied.bms.wavNameBytePrefixes!['aあ.wav'] = 'ffff';
  expect(chart.bms.wavNameBytePrefixes!['aあ.wav']).toBe('61e3');
  const parsed = parseChart(JSON.stringify(chart), 'json');
  expect(parsed.bms.wavNameBytePrefixes).toEqual(chart.bms.wavNameBytePrefixes);
  for (const [draw, path] of [
    [1, 'aあ.wav'],
    [2, 'bあ.wav'],
  ] as const) {
    const resolved = resolveBMSControlFlowWithDraws(parsed, [{ command: 'RANDOM', range: 2, value: draw }]);
    expect(resolved.resources.wav['01']).toBe(path);
    expect(resolved.bms.wavNameBytePrefixes![path]).toBe(draw === 1 ? '61e3' : '62e3');
  }
});

test('JSON normalization validates byte prefixes without accepting arbitrary values', () => {
  const chart = parseBMSBytes(utf8('#WAV01 aa.wav'));
  const raw = {
    ...chart,
    bms: { ...chart.bms, wavNameBytePrefixes: { 'aa.wav': 'AABB', a: 'aa', b: '', c: 'abc', d: 1, e: 'aabbcc' } },
  };
  expect(parseChart(JSON.stringify(raw), 'json').bms.wavNameBytePrefixes).toEqual({ 'aa.wav': 'aabb', a: 'aa' });
});

test('reads a MacBeat .mbm body: bare CR line ends and lowercase, tab-separated #wavcmd', () => {
  const text = '#TITLE MOD\r#BPM 120\r#WAV0E tone.wav\r#wavcmd\t00 0E 61\r#00111:0E\r';
  const chart = parseBMSBytes(new TextEncoder().encode(text));
  expect(chart.metadata.title).toBe('MOD');
  expect(chart.bms.wavCmds).toEqual(['00 0E 61']);
  expect(chart.events).toMatchObject([{ channel: '11', value: '0E' }]);
});
