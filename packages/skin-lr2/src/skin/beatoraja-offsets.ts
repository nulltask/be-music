/**
 * What a skin of beatoraja's dialect lets the player set beyond its own options and files: the offsets it declares
 * (`#CUSTOMOFFSET`), and the offsets and options beatoraja adds to every play skin. Source: `LR2SkinHeaderLoader`.
 */

import type { LR2BuiltInPlayOption } from './dialect-types.ts';
import { toNumber } from './fields.ts';
import { OFFSET_LIMIT } from './offset-ids.ts';
import type { LR2SkinConfig } from './config.ts';
import type { LR2CustomOffset, LR2CustomOption } from './types.ts';

const OFFSET_ALL = 10;
const OFFSET_NOTES = 30;
const OFFSET_JUDGE = 32;
const OFFSET_JUDGE_DETAIL = 33;

/** The axes of an offset, in the order of `#CUSTOMOFFSET`'s columns. */
const OFFSET_AXES: LR2CustomOffset['axes'] = ['x', 'y', 'w', 'h', 'r', 'a'];

/** `#CUSTOMOFFSET,name,id,x,y,w,h,r,a`. An axis without a column is offered. */
export function parseCustomOffset(row: readonly string[]): LR2CustomOffset | undefined {
  const id = Math.trunc(toNumber(row[2], 0));
  if (id <= 0 || id >= OFFSET_LIMIT) return undefined;
  const axes = OFFSET_AXES.filter((_axis, index) => toNumber(row[index + 3], 1) > 0);
  return { id, name: (row[1] ?? '').trim(), axes };
}

/** The offsets beatoraja adds to every play skin of its LR2 dialect, under the names it shows. */
const PLAY_OFFSETS: readonly LR2CustomOffset[] = [
  { id: OFFSET_ALL, name: 'All offset(%)', axes: ['x', 'y', 'w', 'h'] },
  { id: OFFSET_NOTES, name: 'Notes offset', axes: ['h'] },
  { id: OFFSET_JUDGE, name: 'Judge offset', axes: ['x', 'y', 'w', 'h', 'a'] },
  { id: OFFSET_JUDGE_DETAIL, name: 'Judge Detail offset', axes: ['x', 'y', 'w', 'h', 'a'] },
];

/**
 * The offsets the player can set on a skin: beatoraja's own on a play skin, then the skin's. A skin that declares an id
 * twice, or one of beatoraja's, keeps the last.
 */
export function listCustomOffsets(declared: readonly LR2CustomOffset[], playSkin: boolean): LR2CustomOffset[] {
  const byId = new Map<number, LR2CustomOffset>();
  for (const offset of playSkin ? PLAY_OFFSETS : []) byId.set(offset.id, offset);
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

const JUDGE_DETAIL_NAME = 'Judge Detail';

/** The op of the first choice of beatoraja's Judge Detail; the others follow it (1998, 1999). */
export const JUDGE_DETAIL_OFF_OP = 1997;

/** The choices of beatoraja's Judge Detail as it names them: nothing, EARLY / LATE, and the milliseconds. */
export const JUDGE_DETAIL_LABELS: readonly string[] = ['Off', 'EARLY/LATE', '+-ms'];

/**
 * The options beatoraja adds to a play skin that the player picks as the skin's own. The other three follow the play
 * options of the same name.
 */
export function listPlayCustomOptions(
  options: readonly LR2BuiltInPlayOption[],
  config: LR2SkinConfig,
): LR2CustomOption[] {
  if (!options.includes('judgeDetail')) return [];
  return [
    {
      name: JUDGE_DETAIL_NAME,
      defaultOp: JUDGE_DETAIL_OFF_OP,
      numChoices: JUDGE_DETAIL_LABELS.length,
      labels: [...JUDGE_DETAIL_LABELS],
      op: pickJudgeDetailOp(config),
    },
  ];
}

/** The op of the choice of Judge Detail the player picked, or its first when the pick is not among them. */
export function pickJudgeDetailOp(config: LR2SkinConfig): number {
  const choice = (config.options?.[JUDGE_DETAIL_NAME] ?? JUDGE_DETAIL_OFF_OP) - JUDGE_DETAIL_OFF_OP;
  return JUDGE_DETAIL_OFF_OP + (JUDGE_DETAIL_LABELS[choice] === undefined ? 0 : choice);
}
