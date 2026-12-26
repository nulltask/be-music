import {
  END_OBJECT_HEADER_COMMANDS,
  EXTENSION_HEADER_COMMANDS,
  parseBMS,
  resolveBMSControlFlow,
} from '@be-music/chart-parser/core';
import { describe, expect, test } from 'vite-plus/test';
import { stringifyBMS } from './bms.ts';
import { areBMSChartsEquivalent } from './equivalence.ts';

const SOURCE = [
  '#TITLE t',
  '#MAKER m',
  '#LNOBJ ZZ',
  '#CNOBJ ZY',
  '#CNOBJ ZX',
  '#HCNOBJ ZW',
  '#HLNOBJ ZV',
  '#LOADINGFILE l.gif',
  '#READYFILE r.wav',
  '#DECIDEFILE d.wav',
  '#PLAYSTOPFILE s.wav',
  '#RESULTFILE res.wav',
  '#RESULTCLEARFILE c.wav',
  '#RESULTFAILFILE f.wav',
  '#RESULTFIRSTFILE first.wav',
  '#SONGSOUNDMODE EXCLUSIVE',
  '#BGAOVERFLOW 1',
  '#DISPLAYBPM 150',
  '#TARGETHASH abc',
  '#OPTION CONSTANT, STRICTMINE',
  '#WAV01 a.wav',
  '#00111:01',
  '#001F1:0A',
  '#001H2:01',
  '#001ST:0001',
  '#001SG:0101',
  '#CONDITIONAL 1.5',
  '#WHEN MISS>=100',
  '#00211:0202',
  '#DEFAULT',
  '#00211:04',
  '#ENDCONDITIONAL',
].join('\n');

/** The header fields of a chart, by command. */
const headers = (json: ReturnType<typeof parseBMS>) => [
  json.bms.bmd,
  ...[...END_OBJECT_HEADER_COMMANDS, ...EXTENSION_HEADER_COMMANDS].map(([command, field]) => [
    command,
    json.bms[field],
  ]),
];

/** The chart without the kept source lines, so the writer has to build every line from the fields. */
function withoutPreservation(source: string, bmd = false) {
  const json = parseBMS(source, { bmd });
  json.preservation.bms = { sourceLines: [], objectLines: [] };
  return json;
}

describe('stringifyBMS with KaleidBeat extensions', () => {
  test('writes the kept source lines back as they were', () => {
    expect(stringifyBMS(parseBMS(SOURCE)).trim().split('\n')).toEqual(SOURCE.split('\n'));
  });

  test('writes the headers, channels and #CONDITIONAL block from the fields', () => {
    const json = withoutPreservation(SOURCE);
    const text = stringifyBMS(json);
    for (const line of SOURCE.split('\n')) expect(text.split('\n'), line).toContain(line);
    const reparsed = parseBMS(text);
    expect(headers(reparsed)).toEqual(headers(json));
    expect(reparsed.metadata.extras).toEqual(json.metadata.extras);
    const played = (chart: typeof json) =>
      resolveBMSControlFlow(chart).events.map((event) => [event.measure, event.channel, event.position, event.value]);
    expect(played(reparsed)).toEqual(played(json));
  });

  test('does not write a KaleidBeat header twice when it is also left in the extras', () => {
    const json = withoutPreservation('#READYFILE r.wav');
    json.metadata.extras.READYFILE = 'old.wav';
    expect(
      stringifyBMS(json)
        .split('\n')
        .filter((line) => line.startsWith('#READYFILE')),
    ).toEqual(['#READYFILE r.wav']);
  });

  test('two charts that differ only in a KaleidBeat header are not equivalent', () => {
    expect(areBMSChartsEquivalent(withoutPreservation('#CNOBJ ZY'), withoutPreservation('#CNOBJ ZX'))).toBe(false);
    expect(areBMSChartsEquivalent(withoutPreservation('#CNOBJ ZY'), withoutPreservation('#TITLE'))).toBe(false);
  });

  test('writes #4K / #6K / #8K back from the kept lines and from the field', () => {
    for (const mode of [4, 6, 8] as const) {
      const source = [`#${mode}K`, '#WAV01 a.wav', '#00111:01'].join('\n');
      expect(stringifyBMS(parseBMS(source)).trim().split('\n')).toEqual(source.split('\n'));
      expect(parseBMS(stringifyBMS(withoutPreservation(source))).bms.keyMode).toBe(mode);
    }
    expect(areBMSChartsEquivalent(withoutPreservation('#4K'), withoutPreservation('#6K'))).toBe(false);
    expect(areBMSChartsEquivalent(withoutPreservation('#4K'), withoutPreservation('#TITLE'))).toBe(false);
  });

  test('a .bmd chart keeps its base-62 ids and sound definitions, and its source lines', () => {
    const source = ['#SOUNDFONT gm.sf2', '#WAV0a P0 N60 V100 G48', '#WAV0A hand.ogg', '#00111:0a0A'].join('\n');
    const json = parseBMS(source, { bmd: true });
    expect(stringifyBMS(json).trim().split('\n')).toEqual(source.split('\n'));
    const rebuilt = parseBMS(stringifyBMS(withoutPreservation(source, true)), { bmd: true });
    expect(rebuilt.resources.wav).toEqual(json.resources.wav);
    expect(rebuilt.events).toEqual(json.events);
    expect(headers(rebuilt)).toEqual(headers(json));
  });
});

test('keeps the original bundled chart hash on bmson export', async () => {
  const { stringifyBmson } = await import('./bmson.ts');
  const hash = 'ab'.repeat(32);
  const chart = parseBMS('#TARGETHASH ' + hash + '\n#BPM 120\n#00111:01');
  expect(JSON.parse(stringifyBmson(chart)).info.target_hash).toBe(hash);
});
