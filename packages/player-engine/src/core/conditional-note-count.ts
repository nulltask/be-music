import { countJudgmentUnits, countRulesetNotesOf } from '../ruleset/facts.ts';
import type { TimedPlayableNote } from '../playable-notes.ts';
import type { ConditionalPlay } from './conditional-play.ts';

/** What the played note count of a play with `#CONDITIONAL` blocks is read from. */
export interface ConditionalNoteCountFacts {
  readonly conditional: Pick<ConditionalPlay, 'blocks' | 'selections'>;
  /** The player's scorable notes, those of every branch included. */
  readonly scorableNotes: readonly TimedPlayableNote[];
  /** The mode of the chart's long notes that name none of their own. */
  readonly chartLNMode: Parameters<typeof countRulesetNotesOf>[1];
  /** The lanes whose notes the ruleset leaves out of its note count: plugout's AUTO SCRATCH. */
  readonly uncountedChannels?: ReadonlySet<string>;
  /** The chart's note count, which counts its `#DEFAULT` branches. */
  readonly noteCount: number;
}

/**
 * Returns a reader of the judgments a play with `#CONDITIONAL` blocks has to make: the chart's note count with the notes
 * of the branch each block took in place of its `#DEFAULT` ones. A block not evaluated yet counts as its `#DEFAULT`
 * branch, and so do the notes before a block's time. The notes are counted once, so a read only adds up the blocks.
 */
export function createConditionalNoteCounter(facts: ConditionalNoteCountFacts): () => number {
  const { blocks, selections } = facts.conditional;
  const unitsOf = blocks.map((block) => block.branches.map(() => 0));
  for (const note of facts.scorableNotes) {
    const tag = note.event.conditional;
    if (tag === undefined || facts.uncountedChannels?.has(note.channel) === true) continue;
    const units = unitsOf[tag.block];
    if (units?.[tag.branch] === undefined || note.seconds < blocks[tag.block]!.seconds) continue;
    units[tag.branch]! += countJudgmentUnits(countRulesetNotesOf([note], facts.chartLNMode));
  }
  return () => {
    let count = facts.noteCount;
    for (let index = 0; index < blocks.length; index += 1) {
      const branch = selections[index];
      if (branch === undefined) continue;
      count += (unitsOf[index]![branch] ?? 0) - (unitsOf[index]![blocks[index]!.defaultBranch] ?? 0);
    }
    return count;
  };
}
