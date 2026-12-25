import { isBackSpinScratchLongNote, type BeMusicLaneKind, type BeMusicLongNote } from '@be-music/player-skin-sdk';
import type { PlayfieldLongNoteLook } from '../../types.ts';

/** What a skin is told of how a long note's tail is taken. */
export type LongNoteTail = Pick<BeMusicLongNote, 'judgedTail' | 'backSpinScratch' | 'releaseTail'>;

const UNJUDGED: LongNoteTail = { judgedTail: false };
const HELD_TO_END: LongNoteTail = {};
const RELEASE: LongNoteTail = { releaseTail: true };
const BACK_SPIN: LongNoteTail = { backSpinScratch: true };

/**
 * How the tail of a long note is taken: let go of a charge note (CN / HCN), spin a scratch one back. An LN and a
 * KaleidBeat HLN have no judged tail. plugout's scratch charge note has one, but only has to be held to it (the engine's
 * `RulesetConfig.heldChargeTail`).
 */
export function resolveLongNoteTail(
  kind: BeMusicLaneKind,
  family: PlayfieldLongNoteLook['family'],
  judgeRuleset: string,
): LongNoteTail {
  if (family !== 'cn' && family !== 'hcn') return UNJUDGED;
  if (!isBackSpinScratchLongNote(kind, family)) return RELEASE;
  return judgeRuleset === 'plugout' ? HELD_TO_END : BACK_SPIN;
}
