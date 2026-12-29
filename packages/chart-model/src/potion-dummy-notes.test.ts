import { createEmptyJSON, type BeMusicEvent, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { createChartFingerprintDocument } from './fingerprint.ts';
import { resolvePotionRecovery } from './potion-dummy-notes.ts';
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

describe('resolvePotionRecovery', () => {
  test('reads the value in base 36 as a percentage', () => {
    expect(resolvePotionRecovery({ value: '01' })).toBe(1);
    expect(resolvePotionRecovery({ value: '0A' })).toBe(10);
    expect(resolvePotionRecovery({ value: '0a' })).toBe(10);
    expect(resolvePotionRecovery({ value: '2S' })).toBe(100);
    expect(resolvePotionRecovery({ value: 'ZZ' })).toBe(1295);
  });

  test('a rest or a malformed value recovers nothing', () => {
    expect(resolvePotionRecovery({ value: '00' })).toBe(0);
    expect(resolvePotionRecovery({ value: '' })).toBe(0);
    expect(resolvePotionRecovery({ value: '0-' })).toBe(0);
    expect(resolvePotionRecovery({ value: 'A' })).toBe(0);
  });

  test('in a base-62 chart the value is a base-62 number and the case matters', () => {
    expect(resolvePotionRecovery({ value: '0A' }, 62)).toBe(10);
    expect(resolvePotionRecovery({ value: '0a' }, 62)).toBe(36);
    expect(resolvePotionRecovery({ value: '1c' }, 62)).toBe(100);
    expect(resolvePotionRecovery({ value: 'zz' }, 62)).toBe(3843);
    expect(resolvePotionRecovery({ value: 'zz' })).toBe(1295);
  });
});

describe('KaleidBeat potion notes', () => {
  test('Fx and Gx objects are potions on the 1P and 2P lanes, apart from the notes and mines', () => {
    const resolved = resolveChart(
      chart([event(0, '11'), event(1, 'F3', '0A'), event(2, 'G6', '05'), event(3, 'F1', '00'), event(3, 'D1')]),
    );
    expect(resolved.potions.map((note) => [note.kind, note.channel, note.beat, note.recovery])).toEqual([
      ['potion', '13', 4, 10],
      ['potion', '26', 8, 5],
    ]);
    expect(resolved.notes).toHaveLength(1);
    expect(resolved.mines).toHaveLength(1);
    expect(resolved.sampleTriggers.map((trigger) => trigger.event.channel)).toEqual(['11']);
  });

  test('a potion enters the fingerprint among the mines, with its recovery as a negative damage', () => {
    const document = createChartFingerprintDocument(
      chart([event(0, '11'), event(1, 'F3', '0A'), event(1, 'D3', '0A')]),
      {
        chartPath: undefined,
      },
    );
    expect('mines' in document ? document.mines.map((mine) => [mine.lane, mine.m, mine.damage]) : undefined).toEqual([
      ['13', '1', '-10'],
      ['13', '1', '10'],
    ]);
  });

  test('a bmson chart reads them too, its exact recovery winning over the value; an LRX chart has none', () => {
    const potion = { ...event(1, 'F3', '03'), bmson: { recovery: 2.5 } };
    const json = chart([potion, event(1, 'H1')]);
    json.sourceFormat = 'bmson';
    expect(resolveChart(json).potions.map((note) => [note.channel, note.recovery])).toEqual([['13', 2.5]]);
    expect(resolveChart(json).dummyNotes.map((note) => [note.kind, note.channel])).toEqual([['tap', '11']]);
    json.sourceFormat = 'lrx';
    expect(resolveChart(json).potions).toEqual([]);
    expect(resolveChart(json).dummyNotes).toEqual([]);
  });
});

describe('KaleidBeat dummy notes', () => {
  test('each family copies a note kind on its lane', () => {
    const resolved = resolveChart(
      chart([
        event(0, '11'),
        event(1, 'H2'),
        event(1, 'I3'),
        event(2, 'L4'),
        event(2, 'M5'),
        event(3, 'N6'),
        event(3, 'O7'),
      ]),
    );
    expect(resolved.dummyNotes.map((note) => [note.kind, note.channel, note.beat, note.dummy])).toEqual([
      ['tap', '12', 4, true],
      ['tap', '23', 4, true],
      ['mine', '14', 8, true],
      ['mine', '25', 8, true],
      ['potion', '16', 12, true],
      ['potion', '27', 12, true],
    ]);
    // None of them is judged, detonates or recovers.
    expect(resolved.notes).toHaveLength(1);
    expect(resolved.mines).toEqual([]);
    expect(resolved.potions).toEqual([]);
  });

  test('Jx and Kx objects pair up into dummy long notes with the chart long-note mode', () => {
    const json = chart([event(1, 'J1'), event(2, 'J1'), event(3, 'J1'), event(1, 'K2'), event(4, 'K2')]);
    json.metadata.lnMode = 3;
    expect(
      resolveChart(json).dummyNotes.map((note) => [note.kind, note.channel, note.beat, note.endBeat, note.lnMode]),
    ).toEqual([
      ['ln', '11', 4, 8, 3],
      ['ln', '22', 4, 16, 3],
      // Nothing ends the third object.
      ['tap', '11', 12, undefined, undefined],
    ]);
  });

  test("a bmson dummy long note's own type wins over the chart's", () => {
    const json = chart([{ ...event(1, 'J1'), bmson: { t: 4 } }, event(2, 'J1'), event(1, 'J2'), event(2, 'J2')]);
    json.sourceFormat = 'bmson';
    json.metadata.lnMode = 2;
    expect(resolveChart(json).dummyNotes.map((note) => [note.channel, note.lnMode])).toEqual([
      ['11', 4],
      ['12', 2],
    ]);
  });

  test('the mode a stitched chart keeps for a dummy long note wins over the chart mode', () => {
    const json = chart([
      { ...event(1, 'J1'), prepared: { lnMode: 1 } },
      event(2, 'J1'),
      event(1, 'J2'),
      event(2, 'J2'),
      // No mode a chart can name.
      { ...event(1, 'J3'), prepared: { lnMode: 9 } },
      event(2, 'J3'),
    ]);
    json.metadata.lnMode = 2;
    expect(resolveChart(json).dummyNotes.map((note) => [note.channel, note.lnMode])).toEqual([
      ['11', 1],
      ['12', 2],
      ['13', 2],
    ]);
  });

  test('dummy and potion objects use their lane for the key mode, and their x7 does not', () => {
    const plain = chart([event(0, '11')]);
    expect(resolveChart(plain).playVariant).toBe('5');
    expect(resolveChart(chart([event(0, '11'), event(1, 'H8')])).playVariant).toBe('7');
    expect(resolveChart(chart([event(0, '11'), event(1, 'F9')])).playVariant).toBe('7');
    expect(resolveChart(chart([event(0, '11'), event(1, 'I1')])).playVariant).toBe('10');
    expect(resolveChart(chart([event(0, '11'), event(1, 'L8'), event(1, 'O1')])).playVariant).toBe('14');
    expect(resolveChart(chart([event(0, '11'), event(1, 'H7'), event(1, 'N7')])).playVariant).toBe('5');
  });

  test('dummy notes do not enter the fingerprint', () => {
    const plain = chart([event(0, '11'), event(0, '18')]);
    const withDummies = chart([event(0, '11'), event(0, '18'), event(1, 'H8'), event(2, 'L9'), event(2, 'N9')]);
    const options = { chartPath: undefined };
    expect(createChartFingerprintDocument(withDummies, options)).toEqual(
      createChartFingerprintDocument(plain, options),
    );
  });
});
