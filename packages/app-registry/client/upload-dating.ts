import type { ZipAttributes } from 'fflate';
import { EXTENDED_TIMESTAMP_ID, extendedTimestampOf, parseModifiedAt } from '../src/drafts/modified-time.ts';

/** The earliest and latest local years `fflate` writes in a DOS date. */
const FFLATE_FIRST_YEAR = 1980;
const FFLATE_LAST_YEAR = 2099;

/**
 * The time and extra field of an upload bundle's entry, from which the Registry reads the file's `ModifiedAt` time
 * back (`zipModifiedTimes`): the local time in the DOS fields and the instant in an extended timestamp, so their
 * difference keeps the time's UTC offset. `fflate` writes the DOS fields from a `Date`'s local getters, so the `Date`
 * is built from the wall clock. An undated file gets 1980-01-01 00:00 alone, which the Registry reads as no date.
 */
export function zipDatingOf(modifiedAt: string | undefined): Pick<ZipAttributes, 'mtime' | 'extra'> {
  const undated = new Date(FFLATE_FIRST_YEAR, 0, 1);
  const time = modifiedAt === undefined ? undefined : parseModifiedAt(modifiedAt);
  if (time === undefined) return { mtime: undated };
  const { wall } = time;
  const stamp = extendedTimestampOf(time.instant);
  const inRange = wall.year >= FFLATE_FIRST_YEAR && wall.year <= FFLATE_LAST_YEAR;
  return {
    mtime: inRange ? new Date(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second) : undated,
    ...(stamp === undefined ? {} : { extra: { [EXTENDED_TIMESTAMP_ID]: stamp } }),
  };
}
