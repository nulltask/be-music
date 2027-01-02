import { createEmptyJSON, type BeMusicEvent, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { createChartFingerprintDocument, createPlayFingerprintDocument } from './fingerprint.ts';
import { countScoredNotes, resolveChart } from './resolved-chart.ts';
import { isCountedNote, isHeldLongNote } from './resolved-notes.ts';

function event(measure: number, channel: string, value = '01', position: [number, number] = [0, 1]): BeMusicEvent {
  return { measure, channel, position, value };
}

function chart(events: BeMusicEvent[], lnObj?: string): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 240;
  json.events = events;
  if (lnObj !== undefined) json.bms.lnObjs = [lnObj];
  return json;
}

const zones = (json: BeMusicJSON) =>
  resolveChart(json)
    .notes.filter((note) => note.judgedZone === true)
    .map((note) => [note.channel, note.beat, note.endBeat]);

const innerBeats = (json: BeMusicJSON) =>
  resolveChart(json)
    .notes.filter((note) => note.zoneInner === true)
    .map((note) => [note.channel, note.beat]);

describe('KaleidBeat FREE ZONE channels', () => {
  test('SF and SH place a one-beat zone on the 1P and 2P scratch columns', () => {
    const json = chart([event(0, '11'), event(0, '21'), event(1, 'SF'), event(2, 'SH'), event(3, 'SF', '00')]);
    expect(zones(json)).toEqual([
      ['17', 4, 5],
      ['27', 8, 9],
    ]);
    // A judged zone is neither a FREE ZONE note of `17` / `27` nor a long note a player holds.
    const zone = resolveChart(json).notes.find((note) => note.judgedZone === true)!;
    expect(zone.kind).toBe('ln');
    expect(zone.freeZone).toBeUndefined();
    expect(isHeldLongNote(zone)).toBe(false);
  });

  test('an SF object that starts no later than the zone before it ends extends that zone', () => {
    const json = chart([
      event(0, '11'),
      // Beats 4, 5 (exactly where the first zone ends) and 5.5 merge; beat 7 starts a zone of its own.
      event(1, 'SF', '01', [0, 4]),
      event(1, 'SF', '01', [1, 4]),
      event(1, 'SF', '01', [3, 8]),
      event(1, 'SF', '01', [3, 4]),
      // The 2P objects do not merge with the 1P ones.
      event(1, 'SH', '01', [1, 8]),
    ]);
    expect(zones(json)).toEqual([
      ['17', 4, 6.5],
      ['27', 4.5, 5.5],
      ['17', 7, 8],
    ]);
  });

  test('the #LNOBJ object right after the first object of a zone ends the zone there', () => {
    const json = chart(
      [
        event(0, '11'),
        event(1, 'SF', '01', [0, 4]),
        event(2, 'SF', 'ZZ', [2, 4]),
        // An end object is looked for after the first object only: this one extends the merged zone.
        event(4, 'SF', '01', [0, 4]),
        event(4, 'SF', '01', [1, 4]),
        event(4, 'SF', 'ZZ', [2, 4]),
      ],
      'ZZ',
    );
    expect(zones(json)).toEqual([
      ['17', 4, 10],
      ['17', 16, 19],
    ]);
    // Without `#LNOBJ` the same objects are zones of one beat.
    expect(zones(chart(json.events))).toEqual([
      ['17', 4, 5],
      ['17', 10, 11],
      ['17', 16, 19],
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

  test('the taps of the scratch lane inside a zone are its inner notes, both ends included', () => {
    const json = chart([
      event(0, '11'),
      event(1, 'SG'),
      event(2, 'SG'),
      event(0, '16', '02', [3, 4]),
      event(1, '16', '02'),
      event(1, '16', '02', [1, 2]),
      event(2, '16', '02'),
      event(2, '16', '02', [1, 4]),
      // Another lane and the other side are not inside the zone.
      event(1, '11', '02', [1, 2]),
      event(1, '26', '02', [1, 2]),
    ]);
    expect(innerBeats(json)).toEqual([
      ['16', 4],
      ['16', 6],
      ['16', 8],
    ]);
  });

  test('a long note of the scratch lane inside a zone keeps its own judgment', () => {
    const json = chart(
      [
        event(1, 'SG'),
        event(3, 'SG'),
        event(1, '16', '02', [1, 2]),
        event(2, '16', 'ZZ'),
        event(2, '16', '03', [1, 2]),
      ],
      'ZZ',
    );
    expect(innerBeats(json)).toEqual([['16', 10]]);
  });

  test('a zone counts as one note and its inner notes as none', () => {
    const json = chart([
      event(0, '11'),
      event(1, 'SF'),
      event(1, '16', '02'),
      event(1, '16', '02', [1, 8]),
      event(2, 'SG'),
      event(3, 'SG'),
      event(4, '16', '02'),
    ]);
    const resolved = resolveChart(json);
    // 11, the two zones and the scratch note outside them.
    expect(resolved.notes.filter(isCountedNote)).toHaveLength(4);
    expect(countScoredNotes(json).notes).toBe(4);
    expect(isCountedNote({ zoneInner: true })).toBe(false);
    expect(isCountedNote({ freeZone: true })).toBe(false);
    expect(isCountedNote({})).toBe(true);
  });

  test('a note inside a long zone stays inner after a shorter zone inside it has ended', () => {
    // A zone over measures 1 to 3 (`SG`), one of a beat at measure 2 (`SF`), and scratch notes across them.
    const json = chart([
      event(0, '11'),
      event(0, '16', '02'),
      event(1, 'SG'),
      event(2, 'SF'),
      event(2, '16', '02'),
      event(2, '16', '02', [1, 2]),
      event(3, 'SG'),
      event(3, '16', '02'),
      event(3, '16', '02', [1, 2]),
      event(4, '16', '02'),
    ]);
    expect(innerBeats(json)).toEqual([
      ['16', 8],
      ['16', 10],
      ['16', 12],
    ]);
  });

  test('objects on 17 and 27 keep the FREE ZONE nobody judges', () => {
    const json = chart([event(0, '11'), event(1, '17'), event(1, '16', '02'), event(2, 'SF')]);
    const resolved = resolveChart(json);
    const legacy = resolved.notes.find((note) => note.freeZone === true)!;
    expect([legacy.channel, legacy.beat, legacy.endBeat, legacy.judgedZone]).toEqual(['17', 4, 5, undefined]);
    expect(resolved.notes.some((note) => note.zoneInner === true)).toBe(false);
    // 11, the scratch note and the SF zone.
    expect(countScoredNotes(json).notes).toBe(3);
  });

  test('a FREE ZONE note leaves no place for a mine, also where a zone takes its own place', () => {
    const minesOf = (...events: BeMusicEvent[]) => {
      const json = chart([event(0, '11'), event(1, 'D7'), ...events]);
      const play = resolveChart(json).mines.map((mine) => mine.beat);
      const listed = createPlayFingerprintDocument(json, { chartPath: undefined }).mines;
      expect(listed).toHaveLength(play.length);
      return play;
    };
    expect(minesOf(event(1, 'SF'))).toEqual([4]);
    expect(minesOf(event(1, '17'))).toEqual([]);
    expect(minesOf(event(1, '17', '02'), event(1, 'SF'))).toEqual([]);
    expect(minesOf(event(1, '17'), event(1, 'SF'))).toEqual([]);
    // The zone goes on past its start, where the note covers nothing.
    expect(minesOf(event(0, '17', '02', [7, 8]), event(0, 'SF', '01', [7, 8]))).toEqual([4]);
    // A long note covers all of its length, whichever object of its start is kept.
    const long = [event(0, '57', '02', [1, 2]), event(1, '57', '02', [1, 2])];
    expect(minesOf(...long)).toEqual([]);
    for (const value of ['01', '03'])
      for (const channel of ['17', 'SF']) expect(minesOf(...long, event(0, channel, value, [1, 2]))).toEqual([]);
  });

  test('a chart whose 17 is a key column has no FREE ZONE', () => {
    // `#PLAYER 3` with notes on `17`: POPN-9.
    const json = chart([
      ...['11', '12', '13', '14', '15', '18', '19', '16', '17'].map((channel) => event(0, channel)),
      event(1, 'SF'),
    ]);
    json.bms.player = 3;
    expect(zones(json)).toEqual([]);
    expect(resolveChart(json).notes).toHaveLength(9);
  });

  test('the fingerprint lists the objects as written, on a lane named after their channel', () => {
    const plain = chart([event(0, '11'), event(1, '16', '02')], 'ZZ');
    const withZones = chart(
      [
        event(0, '11'),
        event(1, '16', '02'),
        event(1, 'SF'),
        event(1, 'SF'),
        event(1, 'SF', 'ZZ', [1, 2]),
        event(2, 'SG', 'ZZ'),
        event(3, 'SI'),
      ],
      'ZZ',
    );
    const options = { chartPath: undefined };
    const document = createChartFingerprintDocument(withZones, options);
    const base = createChartFingerprintDocument(plain, options);
    expect(document.notes).toEqual([
      ...base.notes,
      // The two objects at one position are one item; only an `SF` / `SH` object can be an `#LNOBJ` end.
      { m: '1', p: '0', lane: 'SF' },
      { m: '1', p: '1/2', lane: 'SF', zoneEnd: true },
      { m: '2', p: '0', lane: 'SG' },
      { m: '3', p: '0', lane: 'SI' },
    ]);
    expect(document).toMatchObject({ laneMode: '5' });
    expect(base).toMatchObject({ laneMode: '5' });
    expect(document.measures).toEqual({ count: '4', lengths: [] });
  });

  test('a chart without them keeps its fingerprint document', () => {
    const json = chart([event(0, '11'), event(1, '17'), event(1, '16', '02')]);
    expect(createChartFingerprintDocument(json, { chartPath: undefined }).notes).toEqual([
      { m: '0', p: '0', lane: '11' },
      { m: '1', p: '0', lane: '16' },
      { m: '1', p: '0', lane: '17', ln: '1', fz: true },
    ]);
  });
});
