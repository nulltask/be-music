/**
 * When an uploaded file last changed (docs/registry-spec.md section 5.1), kept so the ZIPs a track offers carry the
 * files' own dates. The time is ISO 8601 to the second with the UTC offset of the clock that dated it
 * (`2008-05-01T21:30:12+09:00`): the instant is what a ZIP's extended timestamp records, and the local time is what
 * its DOS fields record, which archivers without the extended timestamp show.
 *
 * Runtime-neutral: the browser dates picked files and reads an uploaded ZIP's dates with it, and the Worker reads an
 * upload bundle's dates and writes the archives with it.
 */

/** A local date and time, as a DOS timestamp or the wall clock of `ModifiedAt` holds it. */
export interface WallClock {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export interface ModifiedTime {
  /** Seconds since the Unix epoch. */
  instant: number;
  /** Minutes east of UTC. */
  offset: number;
  wall: WallClock;
}

const PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})([+-])(\d{2}):(\d{2})$/;
/** UTC offsets in use span -12:00 to +14:00. */
const MAX_OFFSET_MINUTES = 14 * 60;

/** Seconds since the epoch of a wall clock read as UTC, or undefined when it names no real date. */
function utcSecondsOf(wall: WallClock): number | undefined {
  const { year, month, day, hour, minute, second } = wall;
  if (month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59 || second > 59) return undefined;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, 0);
  // A day past the month's end rolls into the next month.
  if (date.getUTCDate() !== day) return undefined;
  return date.getTime() / 1000;
}

function wallOfUTCSeconds(seconds: number): WallClock {
  const date = new Date(seconds * 1000);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
  };
}

/** The time a `ModifiedAt` string names, or undefined when it is not one. */
export function parseModifiedAt(value: string): ModifiedTime | undefined {
  const match = PATTERN.exec(value);
  if (match === null) return undefined;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const wall = { year, month, day, hour, minute, second };
  const offset = (match[7] === '-' ? -1 : 1) * (Number(match[8]) * 60 + Number(match[9]));
  if (Number(match[9]) > 59 || Math.abs(offset) > MAX_OFFSET_MINUTES) return undefined;
  const local = utcSecondsOf(wall);
  if (local === undefined) return undefined;
  return { instant: local - offset * 60, offset, wall };
}

/** Whether a string is a `ModifiedAt` time. */
export const isModifiedAt = (value: string): boolean => parseModifiedAt(value) !== undefined;

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

/**
 * The `ModifiedAt` string of an instant (seconds since the epoch, whole seconds kept) on a clock `offset` minutes
 * east of UTC, or undefined when the local year falls outside 0000 to 9999 or the offset is not one in use.
 */
export function formatModifiedAt(instant: number, offset: number): string | undefined {
  if (!Number.isFinite(instant) || !Number.isInteger(offset) || Math.abs(offset) > MAX_OFFSET_MINUTES) return undefined;
  const wall = wallOfUTCSeconds(Math.floor(instant) + offset * 60);
  if (wall.year < 0 || wall.year > 9999) return undefined;
  const sign = offset < 0 ? '-' : '+';
  const magnitude = Math.abs(offset);
  return (
    `${pad(wall.year, 4)}-${pad(wall.month)}-${pad(wall.day)}T${pad(wall.hour)}:${pad(wall.minute)}:${pad(wall.second)}` +
    `${sign}${pad(Math.floor(magnitude / 60))}:${pad(magnitude % 60)}`
  );
}

/** The `ModifiedAt` string of a time in milliseconds (`File.lastModified`), on this runtime's clock. */
export function localModifiedAt(milliseconds: number): string | undefined {
  if (!Number.isFinite(milliseconds)) return undefined;
  return formatModifiedAt(Math.floor(milliseconds / 1000), 0 - new Date(milliseconds).getTimezoneOffset());
}

/** The UTC offset, in minutes east, of this runtime's clock at a local time. */
export function localOffsetAt(wall: WallClock): number {
  const date = new Date(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  // `0 -` keeps UTC at 0, not -0.
  return 0 - date.getTimezoneOffset();
}

/** The earliest and latest times a DOS timestamp can hold: 1980-01-01 00:00:00 and 2107-12-31 23:59:58. */
const DOS_FIRST_YEAR = 1980;
const DOS_LAST_YEAR = 2107;

/**
 * The DOS date and time fields of a ZIP header for a local time: two-second steps, held to the range DOS can hold. The
 * extended timestamp beside them keeps the exact instant.
 */
export function dosDateTimeOf(wall: WallClock): { date: number; time: number } {
  if (wall.year < DOS_FIRST_YEAR) return { date: (1 << 5) | 1, time: 0 };
  if (wall.year > DOS_LAST_YEAR) {
    return { date: ((DOS_LAST_YEAR - DOS_FIRST_YEAR) << 9) | (12 << 5) | 31, time: (23 << 11) | (59 << 5) | 29 };
  }
  return {
    date: ((wall.year - DOS_FIRST_YEAR) << 9) | (wall.month << 5) | wall.day,
    time: (wall.hour << 11) | (wall.minute << 5) | (wall.second >> 1),
  };
}

/** The local time DOS date and time fields hold, or undefined when they name no real time. */
export function wallOfDOSDateTime(date: number, time: number): WallClock | undefined {
  const wall = {
    year: DOS_FIRST_YEAR + (date >> 9),
    month: (date >> 5) & 0x0f,
    day: date & 0x1f,
    hour: time >> 11,
    minute: (time >> 5) & 0x3f,
    second: (time & 0x1f) * 2,
  };
  return utcSecondsOf(wall) === undefined ? undefined : wall;
}

/** The extra field ID of the Info-ZIP extended timestamp: the modification time as signed 32-bit Unix seconds. */
export const EXTENDED_TIMESTAMP_ID = 0x5455;
/** The extra field ID of the NTFS times 7-Zip and Windows tools write: the modification time as a FILETIME. */
const NTFS_TIMES_ID = 0x000a;
/** Seconds between 1601-01-01, where a FILETIME counts from, and the Unix epoch. */
const FILETIME_EPOCH_SECONDS = 11_644_473_600;

/**
 * The data of an extended timestamp extra field holding only the modification time, the same in a local and a central
 * header; undefined when the instant does not fit its signed 32-bit seconds (before 1901 or after 2038).
 */
export function extendedTimestampOf(instant: number): Uint8Array | undefined {
  if (instant < -0x80000000 || instant > 0x7fffffff) return undefined;
  const bytes = new Uint8Array(5);
  bytes[0] = 1;
  new DataView(bytes.buffer).setInt32(1, instant, true);
  return bytes;
}

/** The modification instant an extra field records, in seconds since the epoch, if it records one. */
function instantOfExtra(view: DataView, start: number, end: number): number | undefined {
  let extended: number | undefined;
  let ntfs: number | undefined;
  for (let at = start; at + 4 <= end;) {
    const id = view.getUint16(at, true);
    const size = view.getUint16(at + 2, true);
    const data = at + 4;
    if (data + size > end) break;
    if (id === EXTENDED_TIMESTAMP_ID && size >= 5 && (view.getUint8(data) & 1) !== 0) {
      extended = view.getInt32(data + 1, true);
    } else if (id === NTFS_TIMES_ID) {
      for (let tag = data + 4; tag + 4 <= data + size;) {
        const tagSize = view.getUint16(tag + 2, true);
        if (view.getUint16(tag, true) === 1 && tagSize >= 8 && tag + 12 <= data + size) {
          const filetime = view.getBigUint64(tag + 4, true);
          if (filetime > 0n) ntfs = Number(filetime / 10_000_000n) - FILETIME_EPOCH_SECONDS;
        }
        tag += 4 + tagSize;
      }
    }
    at = data + size;
  }
  return extended ?? ntfs;
}

/**
 * The `ModifiedAt` time of a ZIP entry from its DOS fields and the instant an extra field records. The DOS fields are
 * a local time on the clock of whoever made the ZIP; with an instant beside them, their difference is that clock's
 * offset, so the time keeps both. Without an instant, the DOS time is read on `offsetAt`'s clock, as an archiver
 * extracting it would. DOS 1980-01-01 00:00:00 alone is the date of a ZIP that recorded none, so it gives none.
 */
export function zipEntryModifiedAt(
  dosDate: number,
  dosTime: number,
  instant: number | undefined,
  offsetAt: (wall: WallClock) => number = localOffsetAt,
): string | undefined {
  const wall = wallOfDOSDateTime(dosDate, dosTime);
  if (instant !== undefined) {
    const local = wall === undefined ? undefined : utcSecondsOf(wall)!;
    if (local !== undefined) {
      const offset = Math.round((local - instant) / 60 / 15) * 15;
      // The DOS fields drop odd seconds; anything further off is not this instant on any clock.
      if (Math.abs(offset) <= MAX_OFFSET_MINUTES && Math.abs(local - instant - offset * 60) <= 2) {
        return formatModifiedAt(instant, offset);
      }
    }
    return formatModifiedAt(instant, offsetAt(wallOfUTCSeconds(instant)));
  }
  if (wall === undefined || (dosDate === ((1 << 5) | 1) && dosTime === 0)) return undefined;
  const offset = offsetAt(wall);
  return formatModifiedAt(utcSecondsOf(wall)! - offset * 60, offset);
}

const latin1 = (bytes: Uint8Array) => String.fromCharCode(...bytes);
const utf8 = new TextDecoder();

/**
 * The `ModifiedAt` time of every entry of a ZIP that records one, by the name `fflate`'s `unzipSync` gives it (UTF-8
 * when the entry says so, Latin-1 otherwise). Reads only the central directory; a ZIP it cannot read gives no times.
 */
export function zipModifiedTimes(
  bytes: Uint8Array,
  offsetAt: (wall: WallClock) => number = localOffsetAt,
): Map<string, string> {
  const times = new Map<string, string>();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  for (; end >= 0 && bytes.length - end <= 65_557; end -= 1) {
    if (view.getUint32(end, true) === 0x06054b50) break;
  }
  if (end < 0 || bytes.length - end > 65_557) return times;
  let count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  if (end >= 20 && view.getUint32(end - 20, true) === 0x07064b50) {
    const zip64 = Number(view.getBigUint64(end - 12, true));
    if (zip64 + 56 <= bytes.length && view.getUint32(zip64, true) === 0x06064b50) {
      count = Number(view.getBigUint64(zip64 + 32, true));
      offset = Number(view.getBigUint64(zip64 + 48, true));
    }
  }
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) break;
    const flags = view.getUint16(offset + 8, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const nameStart = offset + 46;
    const extraStart = nameStart + nameLength;
    const extraEnd = extraStart + extraLength;
    if (extraEnd > bytes.length) break;
    const nameBytes = bytes.subarray(nameStart, extraStart);
    const name = flags & 0x0800 ? utf8.decode(nameBytes) : latin1(nameBytes);
    const time = zipEntryModifiedAt(
      view.getUint16(offset + 14, true),
      view.getUint16(offset + 12, true),
      instantOfExtra(view, extraStart, extraEnd),
      offsetAt,
    );
    if (time !== undefined) times.set(name, time);
    offset = extraEnd + commentLength;
  }
  return times;
}
