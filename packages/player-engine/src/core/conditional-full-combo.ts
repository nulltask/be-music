import { countJudgmentUnits, countRulesetNotesOf } from '../ruleset/facts.ts';
import type { TimedPlayableNote } from '../playable-notes.ts';
import { isDormantConditionalTag, type ConditionalPlay } from './conditional-play.ts';
import type { JudgeCoreSummary } from './judge-core-types.ts';

/** What the full-combo verdict of a play with `#CONDITIONAL` blocks is read from. */
export interface ConditionalFullComboFacts {
  readonly conditional: Pick<ConditionalPlay, 'blocks' | 'selections'>;
  /** The player's scorable notes, those of every branch included, in the order of their time. */
  readonly scorableNotes: readonly TimedPlayableNote[];
  /** The mode of the chart's long notes that name none of their own. */
  readonly chartLNMode: Parameters<typeof countRulesetNotesOf>[1];
  /** The lanes whose notes the ruleset leaves out of `summary.total`: plugout's AUTO SCRATCH. */
  readonly uncountedChannels?: ReadonlySet<string>;
  readonly summary: JudgeCoreSummary;
  /** The running combo, given when the ruleset breaks combo on an empty POOR. */
  readonly combo?: number;
}

/**
 * Whether a play with `#CONDITIONAL` blocks is a full combo so far: every note it played is judged, all of them GOOD or
 * better. `summary.total` counts the chart with its `#DEFAULT` branches, so the counts alone cannot tell: the branch
 * taken may hold more notes, and the total is reached in spite of a miss, or fewer, and it is never reached. A play that
 * has notes left, or a block left to evaluate that could bring some in, is none.
 */
export function isConditionalFullCombo(facts: ConditionalFullComboFacts): boolean {
  const { conditional, scorableNotes, chartLNMode, uncountedChannels, summary, combo } = facts;
  if (summary.bad > 0 || summary.poor > (summary.minePoor ?? 0)) return false;
  const hits = summary.perfect + summary.great + summary.good;
  if (hits === 0 || (combo !== undefined && summary.emptyPoor > 0 && combo !== hits)) return false;
  let played = summary.total;
  // From the last note back: it is the one a play in progress still has to judge.
  for (let index = scorableNotes.length - 1; index >= 0; index -= 1) {
    const note = scorableNotes[index]!;
    const hidden = note.conditionalHidden === true;
    const uncounted = uncountedChannels?.has(note.channel) === true;
    if (!hidden && !uncounted && !note.judged) return false;
    const tag = note.event.conditional;
    if (tag === undefined) continue;
    if (hidden && conditional.selections[tag.block] === undefined) return false;
    if (uncounted) continue;
    // The total counts the default branches: add a note a block brought in, take away one it replaced.
    if (isDormantConditionalTag(tag, conditional.blocks) === hidden) continue;
    const units = countJudgmentUnits(countRulesetNotesOf([note], chartLNMode));
    played += hidden ? -units : units;
  }
  // A long note still held is marked judged from its head on, and a note the play ended before reaching is marked judged
  // without a judgment.
  return hits >= played;
}
