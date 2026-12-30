import type { TimedPlayableNote } from '../playable-notes.ts';
import type { ConditionalChoices } from './conditional-play.ts';
import type { JudgeCoreSummary } from './judge-core-types.ts';

/** What the full-combo verdict of a play with `#CONDITIONAL` blocks is read from. */
export interface ConditionalFullComboFacts {
  readonly conditional: Pick<ConditionalChoices, 'run'>;
  /** The player's scorable notes, those of every branch included, in the order of their time. */
  readonly scorableNotes: readonly TimedPlayableNote[];
  /** The lanes whose notes the ruleset leaves out of `summary.total`: plugout's AUTO SCRATCH. */
  readonly uncountedChannels?: ReadonlySet<string>;
  /** Reads the judgments the play has to make (`createConditionalNoteCounter`). */
  readonly playedNoteCount: () => number;
  readonly summary: JudgeCoreSummary;
  /** The running combo, given when the ruleset breaks combo on an empty POOR. */
  readonly combo?: number;
  /** A BAD leaves its note to be judged again (`RulesetConfig.oneMissPerNote`), so the combo tells whether one counts. */
  readonly oneMissPerNote?: true | undefined;
}

/**
 * Whether a play with `#CONDITIONAL` blocks is a full combo so far: every note it played is judged, all of them GOOD or
 * better. `summary.total` counts the chart with its `#DEFAULT` branches, so the counts alone cannot tell: the branch
 * taken may hold more notes, and the total is reached in spite of a miss, or fewer, and it is never reached. A play that
 * has notes left, or a block left to evaluate that could bring some in, is none.
 */
export function isConditionalFullCombo(facts: ConditionalFullComboFacts): boolean {
  const { conditional, scorableNotes, uncountedChannels, summary, combo, oneMissPerNote } = facts;
  if ((summary.bad > 0 && oneMissPerNote !== true) || summary.poor > (summary.minePoor ?? 0)) return false;
  const hits = summary.perfect + summary.great + summary.good;
  if (hits === 0 || (combo !== undefined && summary.emptyPoor + summary.bad > 0 && combo !== hits)) return false;
  // From the last note back: it is the one a play in progress still has to judge.
  for (let index = scorableNotes.length - 1; index >= 0; index -= 1) {
    const note = scorableNotes[index]!;
    if (note.conditionalHidden === true) {
      const tag = note.event.prepared?.conditional;
      if (tag !== undefined && conditional.run.selections[tag.block] === undefined) return false;
    } else if (!note.judged && uncountedChannels?.has(note.channel) !== true) {
      return false;
    }
  }
  // A long note still held is marked judged from its head on, and a note the play ended before reaching is marked judged
  // without a judgment.
  return hits >= facts.playedNoteCount();
}
