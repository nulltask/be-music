import { zipSync } from 'fflate';
import { describe, expect, test } from 'vite-plus/test';
import {
  dosDateTimeOf,
  extendedTimestampOf,
  formatModifiedAt,
  isModifiedAt,
  localModifiedAt,
  parseModifiedAt,
  wallOfDOSDateTime,
  zipEntryModifiedAt,
  zipModifiedTimes,
} from './modified-time.ts';

const JST = 9 * 60;
const instantOf = (iso: string) => Date.parse(iso) / 1000;

describe('parseModifiedAt / formatModifiedAt', () => {
  test('keep the instant and the local time of a time with its offset', () => {
    expect(parseModifiedAt('2008-05-01T21:30:13+09:00')).toEqual({
      instant: instantOf('2008-05-01T12:30:13Z'),
      offset: JST,
      wall: { year: 2008, month: 5, day: 1, hour: 21, minute: 30, second: 13 },
    });
    expect(formatModifiedAt(instantOf('2008-05-01T12:30:13Z'), JST)).toBe('2008-05-01T21:30:13+09:00');
    expect(formatModifiedAt(instantOf('2008-05-02T01:00:00Z'), -330)).toBe('2008-05-01T19:30:00-05:30');
    expect(formatModifiedAt(instantOf('1970-01-01T00:00:00Z') + 0.9, 0)).toBe('1970-01-01T00:00:00+00:00');
  });

  test('refuse what is not such a time', () => {
    for (const value of [
      '2008-05-01T21:30:13Z',
      '2008-05-01T21:30:13',
      '2008-05-01T21:30:13.000+09:00',
      '2008-02-30T00:00:00+09:00',
      '2008-13-01T00:00:00+09:00',
      '2008-05-01T24:00:00+09:00',
      '2008-05-01T00:00:00+15:00',
      '2008-05-01T00:00:00+09:60',
    ]) {
      expect(isModifiedAt(value), value).toBe(false);
    }
    expect(isModifiedAt('2008-02-29T00:00:00-12:00')).toBe(true);
    expect(formatModifiedAt(Number.NaN, 0)).toBeUndefined();
    expect(formatModifiedAt(0, 15 * 60)).toBeUndefined();
  });

  test('localModifiedAt dates a millisecond time on this clock', () => {
    const time = parseModifiedAt(localModifiedAt(Date.UTC(2020, 6, 1, 12, 0, 0, 999))!)!;
    expect(time.instant).toBe(instantOf('2020-07-01T12:00:00Z'));
    expect(time.offset).toBe(0 - new Date(Date.UTC(2020, 6, 1, 12)).getTimezoneOffset());
    expect(localModifiedAt(Number.NaN)).toBeUndefined();
  });
});

describe('DOS date and time', () => {
  test('hold the local time in two-second steps, within the range DOS can hold', () => {
    const wall = { year: 2008, month: 5, day: 1, hour: 21, minute: 30, second: 13 };
    const dos = dosDateTimeOf(wall);
    expect(dos).toEqual({ date: (28 << 9) | (5 << 5) | 1, time: (21 << 11) | (30 << 5) | 6 });
    expect(wallOfDOSDateTime(dos.date, dos.time)).toEqual({ ...wall, second: 12 });
    expect(dosDateTimeOf({ ...wall, year: 1975 })).toEqual({ date: 0x21, time: 0 });
    expect(wallOfDOSDateTime(...(Object.values(dosDateTimeOf({ ...wall, year: 2200 })) as [number, number]))).toEqual({
      year: 2107,
      month: 12,
      day: 31,
      hour: 23,
      minute: 59,
      second: 58,
    });
    expect(wallOfDOSDateTime(0, 0)).toBeUndefined();
  });
});

describe('zipEntryModifiedAt', () => {
  const dos = dosDateTimeOf({ year: 2008, month: 5, day: 1, hour: 21, minute: 30, second: 13 });

  test('takes the offset of the clock that made the ZIP from its DOS time and the instant beside it', () => {
    const instant = instantOf('2008-05-01T12:30:13Z');
    expect(zipEntryModifiedAt(dos.date, dos.time, instant, () => 0)).toBe('2008-05-01T21:30:13+09:00');
  });

  test('reads a DOS time alone on the given clock', () => {
    expect(zipEntryModifiedAt(dos.date, dos.time, undefined, () => JST)).toBe('2008-05-01T21:30:12+09:00');
    expect(zipEntryModifiedAt(dos.date, dos.time, undefined, () => 0)).toBe('2008-05-01T21:30:12+00:00');
  });

  test("keeps an instant whose DOS time is no clock's, on the given clock", () => {
    const instant = instantOf('2008-05-01T12:30:13Z') + 7;
    expect(zipEntryModifiedAt(dos.date, dos.time, instant, () => 60)).toBe('2008-05-01T13:30:20+01:00');
    expect(zipEntryModifiedAt(0x21, 0, instant, () => 0)).toBe('2008-05-01T12:30:20+00:00');
  });

  test('gives no time for 1980-01-01 00:00 alone, a ZIP that recorded none', () => {
    expect(zipEntryModifiedAt(0x21, 0, undefined, () => JST)).toBeUndefined();
    expect(zipEntryModifiedAt(0, 0, undefined, () => JST)).toBeUndefined();
  });
});

describe('zipModifiedTimes', () => {
  const bytes = new Uint8Array([1, 2, 3]);

  test('reads the times of the entries of a ZIP by the names unzipSync gives them', () => {
    const stamp = extendedTimestampOf(instantOf('2008-05-01T12:30:13Z'))!;
    const zip = zipSync({
      'with-stamp.bms': [bytes, { mtime: new Date(2008, 4, 1, 21, 30, 12), extra: { 0x5455: stamp } }],
      '曲/dos-only.wav': [bytes, { mtime: new Date(2010, 0, 2, 3, 4, 6) }],
      'undated.txt': [bytes, { mtime: new Date(1980, 0, 1) }],
    });
    const times = zipModifiedTimes(zip, () => JST);
    expect(Object.fromEntries(times)).toEqual({
      // The DOS fields come from this runtime's clock, so the offset is only JST when that clock is.
      'with-stamp.bms': formatModifiedAt(
        instantOf('2008-05-01T12:30:13Z'),
        Math.round((Date.UTC(2008, 4, 1, 21, 30, 12) / 1000 - instantOf('2008-05-01T12:30:13Z')) / 900) * 15,
      ),
      '曲/dos-only.wav': '2010-01-02T03:04:06+09:00',
    });
  });

  test('reads the modification time 7-Zip records as NTFS times', () => {
    const extra = new Uint8Array(32);
    const view = new DataView(extra.buffer);
    view.setUint16(4, 1, true);
    view.setUint16(6, 24, true);
    view.setBigUint64(8, (BigInt(instantOf('2008-05-01T12:30:13Z')) + 11_644_473_600n) * 10_000_000n, true);
    const zip = zipSync({ 'a.bms': [bytes, { mtime: new Date(1980, 0, 1), extra: { 0x000a: extra } }] });
    expect(zipModifiedTimes(zip, () => 0).get('a.bms')).toBe('2008-05-01T12:30:13+00:00');
  });

  test('gives no times for what is not a ZIP', () => {
    expect(zipModifiedTimes(new Uint8Array(100)).size).toBe(0);
    expect(zipModifiedTimes(new Uint8Array(0)).size).toBe(0);
  });
});
