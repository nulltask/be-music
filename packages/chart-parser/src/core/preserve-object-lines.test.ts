import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vite-plus/test';
import type { BeMusicJSON } from '@be-music/chart-source';
import { listObjectLinesOutsideControlFlow, parseBMS, parseBMSBytes } from '../index.ts';

const FIXTURES = new URL('../../../../test/fixtures/', import.meta.url);
const CHARTS = readdirSync(FIXTURES).filter((name) => /\.(bms|bme|bml|pms)$/i.test(name));

/** `chart` without the object data lines outside control flow, which `preserveObjectLines: false` never lists. */
function withoutObjectLines(chart: BeMusicJSON): BeMusicJSON {
  const captured = new Set<unknown>(chart.bms.controlFlow);
  const sourceLines = chart.preservation.bms.sourceLines.filter((line) => line.kind !== 'object' || captured.has(line));
  return { ...chart, preservation: { ...chart.preservation, bms: { sourceLines } } };
}

describe('parseBMS without the object lines', () => {
  test.each(CHARTS)('is the same chart but for its preserved object lines: %s', (name) => {
    const bytes = new Uint8Array(readFileSync(new URL(name, FIXTURES)));
    expect(parseBMSBytes(bytes, { preserveObjectLines: false })).toEqual(withoutObjectLines(parseBMSBytes(bytes)));
  });

  test('keeps the order of the lines that share a position, in and out of control flow', () => {
    const text = [
      '#BPM 120',
      '#BPM01 150',
      '#BPM02 180',
      '#00108:01',
      '#00111:0101',
      '#00102:0.5',
      '#00108:02',
      '#00111:0200',
      '#RANDOM 1',
      '#IF 1',
      '#00108:01',
      '#00102:0.75',
      '#ENDIF',
      '#ENDRANDOM',
      '#00108:02',
      '#00102:1',
    ].join('\n');
    const chart = parseBMS(text, { preserveObjectLines: false });
    expect(chart).toEqual(withoutObjectLines(parseBMS(text)));
    expect(chart.events.filter(({ channel }) => channel === '08').map((event) => event.bmsLineOrder)).toEqual([
      3, 6, 14,
    ]);
    expect(listObjectLinesOutsideControlFlow(chart.preservation.bms.sourceLines)).toEqual([]);
  });
});
