/**
 * The ids of the offsets a destination of beatoraja's dialect follows (`LR2SkinLoader.readOffset`,
 * `SkinObject.setOffsetID`).
 */

/** beatoraja's own offset ids (`SkinProperty`) that commands follow without naming them. */
const OFFSET_LIFT = 3;
const OFFSET_HIDDEN_COVER = 5;
const OFFSET_NOTES = 30;
const OFFSET_JUDGE = 32;
/** Ids from here on name nothing. */
export const OFFSET_LIMIT = 200;

/** The first column that names an offset. */
const FIRST_OFFSET_COLUMN = 21;

const IMPLICIT_OFFSETS: Readonly<Record<string, readonly number[]>> = {
  '#DST_LINE': [OFFSET_LIFT],
  '#DST_JUDGELINE': [OFFSET_LIFT],
  '#DST_LIFT': [OFFSET_LIFT],
  '#DST_HIDDEN': [OFFSET_LIFT, OFFSET_HIDDEN_COVER],
  '#DST_NOTE': [OFFSET_NOTES],
  '#DST_NOWJUDGE_1P': [OFFSET_JUDGE, OFFSET_LIFT],
  '#DST_NOWJUDGE_2P': [OFFSET_JUDGE, OFFSET_LIFT],
  '#DST_NOWJUDGE_3P': [OFFSET_JUDGE, OFFSET_LIFT],
  '#DST_NOWCOMBO_1P': [OFFSET_JUDGE, OFFSET_LIFT],
  '#DST_NOWCOMBO_2P': [OFFSET_JUDGE, OFFSET_LIFT],
  '#DST_NOWCOMBO_3P': [OFFSET_JUDGE, OFFSET_LIFT],
};

/**
 * The offsets a `#DST_*` row follows: those its command always does, then one for each column from 21 on, or `undefined`
 * for none. An id counts once.
 */
export function parseOffsetIds(row: readonly string[]): number[] | undefined {
  const ids = new Set(IMPLICIT_OFFSETS[(row[0] ?? '').toUpperCase()]);
  for (const column of row.slice(FIRST_OFFSET_COLUMN)) {
    // beatoraja keeps the digits and drops anything else in the column.
    const id = Number.parseInt(column.replaceAll(/[^0-9-]/gu, ''), 10);
    if (id > 0 && id < OFFSET_LIMIT) ids.add(id);
  }
  return ids.size > 0 ? [...ids] : undefined;
}
