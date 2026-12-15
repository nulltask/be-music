import { createEmptyJSON, type BeMusicEvent, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { createChartFingerprintDocument } from './fingerprint.ts';
import { resolveChart } from './resolved-chart.ts';

function event(measure: number, channel: string, value = '01'): BeMusicEvent {
  return { measure, channel, position: [0, 1], value };
}

function chart(events: BeMusicEvent[]): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 240;
  json.events = events;
  return json;
}

const zones = (json: BeMusicJSON) =>
  resolveChart(json)
    .notes.filter((note) => note.freeZone === true)
    .map((note) => [note.channel, note.beat, note.endBeat]);

describe('KaleidBeat FREE ZONE channels', () => {
  test('SF and SH place a one-beat zone on the 1P and 2P scratch columns', () => {
    const json = chart([event(0, '11'), event(0, '21'), event(1, 'SF'), event(2, 'SH'), event(3, 'SF', '00')]);
    expect(zones(json)).toEqual([
      ['17', 4, 5],
      ['27', 8, 9],
    ]);
  });

  test('SG and SI objects pair up into zones of their own length', () => {
    const json = chart([
      event(0, '11'),
      event(0, '21'),
      event(1, 'SG'),
      event(3, 'SG'),
      event(4, 'SG'),
      event(2, 'SI'),
      event(5, 'SI'),
    ]);
    // The third SG object opens a zone nothing ends: it keeps the usual length.
    expect(zones(json)).toEqual([
      ['17', 4, 12],
      ['27', 8, 20],
      ['17', 16, 17],
    ]);
  });

  test('they are not scored', () => {
    const resolved = resolveChart(chart([event(0, '11'), event(1, 'SF'), event(2, 'SG'), event(3, 'SG')]));
    expect(resolved.notes).toHaveLength(3);
    expect(resolved.notes.filter((note) => note.freeZone !== true)).toHaveLength(1);
  });

  test('a chart whose 17 is a key column has no FREE ZONE', () => {
    // 11..19 used: POPN-9.
    const json = chart([
      ...['11', '12', '13', '14', '15', '18', '19', '16', '17'].map((channel) => event(0, channel)),
      event(1, 'SF'),
    ]);
    expect(zones(json)).toEqual([]);
    expect(resolveChart(json).notes).toHaveLength(9);
  });

  test('they leave the fingerprint alone', () => {
    const plain = chart([event(0, '11')]);
    const withZones = chart([event(0, '11'), event(1, 'SF'), event(2, 'SG'), event(3, 'SG')]);
    const options = { chartPath: undefined };
    expect(createChartFingerprintDocument(withZones, options)).toEqual(createChartFingerprintDocument(plain, options));
  });
});
