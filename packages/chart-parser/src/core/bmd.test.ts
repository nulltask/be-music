import { describe, expect, test } from 'vite-plus/test';
import { parseBMSBytes } from './bms-bytes.ts';
import { parseBMS, parseChart } from './parser.ts';

const BMD = [
  '#SOUNDFONT gm.sf2',
  '#WAV0a P0 N60 V100 G48 ; piano',
  '#WAV0A hand.ogg ; a file',
  '#00111:0a 0A 00 00 ; spaced',
  '#00112:0A;0a',
].join('\n');

describe('.bmd charts', () => {
  test('reads object ids in base 62 without #BASE 62 and marks the chart', () => {
    const json = parseBMS(BMD, { bmd: true });
    expect(json.idBase).toBe(62);
    expect(json.bms.bmd).toBe(true);
    expect(json.bms.soundFont).toBe('gm.sf2');
    expect(json.resources.wav).toEqual({ '0a': 'P0 N60 V100 G48', '0A': 'hand.ogg' });
  });

  test('skips whitespace in object data and stops at a semicolon', () => {
    const json = parseBMS(BMD, { bmd: true });
    expect(json.events.map((event) => [event.channel, event.position, event.value])).toEqual([
      ['11', [0, 4], '0a'],
      ['12', [0, 1], '0A'],
      ['11', [1, 4], '0A'],
    ]);
  });

  test('needs the colon of an object line, which plain BMS does not', () => {
    const line = '#00111 0102';
    expect(parseBMS(line, { bmd: true }).events).toEqual([]);
    expect(parseBMS(line).events).toHaveLength(2);
  });

  test('the bmd hint of parseChart and the option of parseBMSBytes select the same rules', () => {
    const expected = parseBMS(BMD, { bmd: true });
    expect(parseChart(BMD, 'bmd').resources.wav).toEqual(expected.resources.wav);
    expect(parseBMSBytes(new TextEncoder().encode(BMD), { bmd: true }).events).toEqual(expected.events);
  });

  test('without the option the same text is plain BMS', () => {
    const json = parseBMS(BMD);
    expect(json.bms.bmd).toBeUndefined();
    expect(json.bms.soundFont).toBe('gm.sf2');
    expect(json.idBase).toBeUndefined();
    expect(json.resources.wav).toEqual({ '0A': 'hand.ogg ; a file' });
  });
});
