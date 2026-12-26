/**
 * What a skin of beatoraja's dialect lets the player set beyond its own options and files: the offsets it declares
 * (`#CUSTOMOFFSET`), and the offsets and options beatoraja adds to every play skin. Source: `LR2SkinHeaderLoader`.
 */

import type { LR2BuiltInPlayOption, LR2CustomOffset } from './dialect-types.ts';
import { toNumber } from './fields.ts';
import { OFFSET_LIMIT } from './offset-ids.ts';
import type { LR2CustomOption } from './types.ts';

const OFFSET_ALL = 10;
const OFFSET_NOTES = 30;
const OFFSET_JUDGE = 32;
const OFFSET_JUDGE_DETAIL = 33;

/** `#CUSTOMOFFSET,name,id,x,y,w,h,r,a`. A value without a column is offered. */
export function parseCustomOffset(row: readonly string[]): LR2CustomOffset | undefined {
  const id = Math.trunc(toNumber(row[2], 0));
  if (id <= 0 || id >= OFFSET_LIMIT) return undefined;
  const offers = (column: number): boolean => toNumber(row[column], 1) > 0;
  return {
    name: (row[1] ?? '').trim(),
    id,
    x: offers(3),
    y: offers(4),
    w: offers(5),
    h: offers(6),
    r: offers(7),
    a: offers(8),
  };
}

const NOT_OFFERED = { x: false, y: false, w: false, h: false, r: false, a: false };

/** The offsets beatoraja adds to every play skin of its LR2 dialect, under the names it shows. */
const PLAY_OFFSETS: readonly LR2CustomOffset[] = [
  { ...NOT_OFFERED, name: 'All offset(%)', id: OFFSET_ALL, x: true, y: true, w: true, h: true },
  { ...NOT_OFFERED, name: 'Notes offset', id: OFFSET_NOTES, h: true },
  { ...NOT_OFFERED, name: 'Judge offset', id: OFFSET_JUDGE, x: true, y: true, w: true, h: true, a: true },
  { ...NOT_OFFERED, name: 'Judge Detail offset', id: OFFSET_JUDGE_DETAIL, x: true, y: true, w: true, h: true, a: true },
];

/**
 * The offsets the player can set on a skin: beatoraja's own on a play skin, then the skin's. A skin that declares an id
 * twice, or one of beatoraja's, keeps the last.
 */
export function listCustomOffsets(declared: readonly LR2CustomOffset[], playSkin: boolean): LR2CustomOffset[] {
  const byId = new Map<number, LR2CustomOffset>();
  for (const offset of playSkin ? PLAY_OFFSETS : []) byId.set(offset.id, { ...offset });
  for (const offset of declared) byId.set(offset.id, offset);
  return [...byId.values()];
}

const BUILT_IN_OPTIONS: readonly LR2BuiltInPlayOption[] = ['bgaSize', 'ghost', 'scoreGraph', 'judgeDetail'];

/** `#CUSTOMOPTION_ADDITION_SETTING,BGA Size,Ghost,Score Graph,Judge Detail`: the options a 0 takes away. */
export function parseRemovedPlayOptions(row: readonly string[]): LR2BuiltInPlayOption[] {
  return BUILT_IN_OPTIONS.filter((_option, index) => (row[index + 1] ?? '').replaceAll(/\D/gu, '') === '0');
}

/** The options beatoraja adds to a play skin, without the `removed` ones. */
export function listBuiltInPlayOptions(
  removed: ReadonlySet<LR2BuiltInPlayOption>,
  playSkin: boolean,
): LR2BuiltInPlayOption[] {
  return playSkin ? BUILT_IN_OPTIONS.filter((option) => !removed.has(option)) : [];
}

/** The choices of beatoraja's Judge Detail: OFF, then EARLY / LATE (1998) and the milliseconds (1999). */
export const JUDGE_DETAIL_OFF_OP = 1997;

/**
 * The options beatoraja adds to a play skin that the player picks as the skin's own. The other three follow the play
 * options of the same name.
 */
export function listPlayCustomOptions(options: readonly LR2BuiltInPlayOption[]): LR2CustomOption[] {
  return options.includes('judgeDetail')
    ? [{ name: 'Judge Detail', defaultOp: JUDGE_DETAIL_OFF_OP, numChoices: 3 }]
    : [];
}
