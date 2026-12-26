/**
 * The replay slots a chart or a course has (beatoraja's four replays per chart): which hold a replay, which the select
 * screen has picked, and how a result screen shows each one.
 */

/** How many replay slots a chart, or a course, has (beatoraja's `MusicSelector.REPLAY`). */
export const REPLAY_SLOT_COUNT = 4;

/**
 * A slot on a result screen, as beatoraja's `AbstractResult.ReplayStatus`: empty, holding a replay saved before, or
 * saved by this result.
 */
export type ReplaySlotState = 'none' | 'exists' | 'saved';

/**
 * The rules beatoraja's result applies to each slot on entry (`ReplayAutoSaveConstraint`, in its order), against the
 * best record as it was before the play: never, on a better (or equal) EX score, fewer (or as few) BP, a better (or
 * equal) max combo, a better (or equal) clear lamp, any of those better, or always.
 */
export const BEATORAJA_REPLAY_AUTO_SAVE_RULES = [
  'never',
  'score-update',
  'score-update-or-equal',
  'miss-count-update',
  'miss-count-update-or-equal',
  'max-combo-update',
  'max-combo-update-or-equal',
  'clear-update',
  'clear-update-or-equal',
  'any-update',
  'always',
] as const;

/**
 * Every auto-save rule: beatoraja's, and the two of LR2's replay save setting (`replaysave` 3 and 4) that beatoraja has
 * no rule for, which look at the play alone: on every clear, and on every full combo.
 */
export const REPLAY_AUTO_SAVE_RULES: readonly ReplayAutoSaveRule[] = [
  ...BEATORAJA_REPLAY_AUTO_SAVE_RULES,
  'lr2:clear',
  'lr2:full-combo',
];

/** A slot's auto-save rule (see {@link REPLAY_AUTO_SAVE_RULES}). */
export type ReplayAutoSaveRule = (typeof BEATORAJA_REPLAY_AUTO_SAVE_RULES)[number] | 'lr2:clear' | 'lr2:full-combo';

/**
 * The slot the select screen picks when the cursor lands on a bar (beatoraja's `RESET_REPLAY`): the first that holds a
 * replay, or `-1` when none does.
 */
export function firstReplaySlot(exists: readonly boolean[]): number {
  for (let slot = 0; slot < REPLAY_SLOT_COUNT; slot += 1) {
    if (exists[slot] === true) return slot;
  }
  return -1;
}

/**
 * The next (`step` 1) or previous (`step` −1) slot after `selected` that holds a replay, going round (beatoraja's
 * `NEXT_REPLAY` / `PREV_REPLAY`); `selected` itself when no other one does.
 */
export function stepReplaySlot(exists: readonly boolean[], selected: number, step: 1 | -1): number {
  for (let offset = 1; offset < REPLAY_SLOT_COUNT; offset += 1) {
    const slot = (((selected + step * offset) % REPLAY_SLOT_COUNT) + REPLAY_SLOT_COUNT) % REPLAY_SLOT_COUNT;
    if (exists[slot] === true) return slot;
  }
  return selected;
}
