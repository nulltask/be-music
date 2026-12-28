import type { LongNoteMode } from '@be-music/chart-model';
import type { TimedPlayableNote } from '../playable-notes.ts';

/**
 * Long Note Override: the play option that plays every long note of a chart as one kind. `AUTO` keeps the kinds the chart
 * gives its notes. It belongs to no ruleset, and gives the same notes under each (ADR 0063).
 */
export const LONG_NOTE_OVERRIDES = ['AUTO', 'FORCE_LN', 'FORCE_CN', 'FORCE_HCN'] as const;
export type LongNoteOverride = (typeof LONG_NOTE_OVERRIDES)[number];

export function isLongNoteOverride(value: unknown): value is LongNoteOverride {
  return (LONG_NOTE_OVERRIDES as readonly unknown[]).includes(value);
}

const OVERRIDE_MODES: Readonly<Record<LongNoteOverride, LongNoteMode | undefined>> = {
  AUTO: undefined,
  FORCE_LN: 1,
  FORCE_CN: 2,
  FORCE_HCN: 3,
};

/** The mode a long note of `mode` is played in under `override`. */
export function resolveOverriddenLongNoteMode(override: LongNoteOverride, mode: LongNoteMode): LongNoteMode {
  return OVERRIDE_MODES[override] ?? mode;
}

/**
 * The override a play runs with: a recorded play's own (a replay, or the arrangement a retry keeps), else the player's.
 * A recorded play without one ran at `AUTO`.
 */
export function resolvePlayedLongNoteOverride(options: {
  longNoteOverride?: LongNoteOverride;
  replay?: { play: { longNoteOverride?: LongNoteOverride } };
  fixedArrangement?: { play: { longNoteOverride?: LongNoteOverride } };
}): LongNoteOverride {
  const recorded = options.replay ?? options.fixedArrangement;
  return (recorded === undefined ? options.longNoteOverride : recorded.play.longNoteOverride) ?? 'AUTO';
}

/**
 * Applies `override` to the judged long notes in `notes`, a play's own copies: each note whose mode changes keeps the one
 * it had in `sourceLongNoteMode`. Heads, tails and sounds stay. A FREE ZONE is no long note, judged or not, and stays too.
 * Returns how many notes changed.
 */
export function applyLongNoteOverride(
  notes: readonly TimedPlayableNote[],
  override: LongNoteOverride,
  chartLNMode: LongNoteMode,
): number {
  const forced = OVERRIDE_MODES[override];
  if (forced === undefined) return 0;
  let changed = 0;
  for (const note of notes) {
    if (note.endSeconds === undefined || note.endSeconds <= note.seconds) continue;
    if (note.freeZone === true || note.judgedZone === true) continue;
    const mode = note.longNoteMode ?? chartLNMode;
    if (mode === forced) continue;
    note.sourceLongNoteMode = mode;
    note.longNoteMode = forced;
    changed += 1;
  }
  return changed;
}
