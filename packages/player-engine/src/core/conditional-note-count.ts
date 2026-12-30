import type { LongNoteMode } from '@be-music/chart-model';
import { countJudgmentUnits, createEmptyRulesetNoteCounts, tallyRulesetNote } from '../ruleset/facts.ts';
import type { TimedPlayableNote } from '../playable-notes.ts';
import { isDormantConditionalTag, type ConditionalPlay } from './conditional-play.ts';

/** What the played note count of a play with `#CONDITIONAL` blocks is read from. */
export interface ConditionalNoteCountFacts {
  readonly conditional: Pick<ConditionalPlay, 'blocks' | 'revision'>;
  /** The player's scorable notes, those of every branch included. */
  readonly scorableNotes: readonly TimedPlayableNote[];
  /** The mode of the chart's long notes that name none of their own. */
  readonly chartLNMode: LongNoteMode;
  /** The lanes whose notes the ruleset leaves out of its note count: plugout's AUTO SCRATCH. */
  readonly uncountedChannels?: ReadonlySet<string>;
  /** The chart's note count, which counts its `#DEFAULT` branches. */
  readonly noteCount: number;
}

/**
 * Returns a reader of the judgments a play with `#CONDITIONAL` blocks has to make: the chart's note count with the notes
 * the blocks brought in, and without the `#DEFAULT` ones they replaced. It counts the notes in play, so a note judged
 * before its block switched counts as it was judged, and a charge note whose tail a block took back to its head counts
 * once. The notes are read again only after a block left its `#DEFAULT`. Create it before the play, while the notes are
 * those of the chart.
 */
export function createConditionalNoteCounter(facts: ConditionalNoteCountFacts): () => number {
  const { conditional, scorableNotes, chartLNMode, uncountedChannels, noteCount } = facts;
  const unitsOf = (note: TimedPlayableNote): number => {
    const counts = createEmptyRulesetNoteCounts();
    tallyRulesetNote(counts, note, chartLNMode);
    return countJudgmentUnits(counts);
  };
  /** The notes the chart counts more than once: its charge notes. */
  const chartedUnits = new Map<TimedPlayableNote, number>();
  for (const note of scorableNotes) if (unitsOf(note) !== 1) chartedUnits.set(note, unitsOf(note));
  let revision: number | undefined;
  let count = noteCount;
  return () => {
    if (conditional.revision === revision) return count;
    revision = conditional.revision;
    count = noteCount;
    for (const note of scorableNotes) {
      if (uncountedChannels?.has(note.channel) === true) continue;
      const isCharted = !isDormantConditionalTag(note.event.prepared?.conditional, conditional.blocks);
      if (note.conditionalHidden !== true) count += unitsOf(note);
      if (isCharted) count -= chartedUnits.get(note) ?? 1;
    }
    return count;
  };
}
