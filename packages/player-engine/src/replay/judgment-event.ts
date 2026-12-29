/** A judgment's kind in a {@link ReplayJudgmentEvent}: a scored window, a missed POOR, or an empty POOR. */
export type ReplayJudgmentKind = 'pgreat' | 'great' | 'good' | 'bad' | 'poor' | 'empty-poor';

/** One judgment a replay simulation scored, with the running totals just after it. */
export interface ReplayJudgmentEvent {
  /**
   * Chart µs the judgment happened at: the press or release that made it, the `#CONDITIONAL` block that input waited for,
   * or the deadline that settled it. Never before the judgments that came first: a note found overdue only after an input
   * settles at that input's time. The clock runs on past an LR2 negative-BPM reversal, where an input is judged at the
   * mirrored time.
   */
  readonly atUs: number;
  readonly judgment: ReplayJudgmentKind;
  /** The lane judged; absent for an empty POOR no lane is known for. */
  readonly channel?: string;
  /** The judged note's head time (µs); absent for an empty POOR, which takes no note. */
  readonly noteTimeUs?: number;
  /** Whether the note is done with this judgment (a tap, a long note's last judgment); false for a charge head. */
  readonly settlesNote: boolean;
  /** Note time minus input time (µs) for a timed judgment: positive is early (FAST). */
  readonly deltaUs?: number;
  readonly combo: number;
  readonly maxCombo: number;
  readonly exScore: number;
  /** The gauge after the judgment, in percent of its maximum. */
  readonly gauge: number;
  /** The notes judged so far, where the judgments do not tell (`ReplayRulesetResult.judgedNotes`). */
  readonly judgedNotes?: number;
}

/** Hears a replay simulation's judgments (`SimulateReplayOptions.onJudgment`). */
export type ReplayJudgmentObserver = (event: ReplayJudgmentEvent) => void;

/** The kinds by judgment index (`JUDGE_PGREAT` … `JUDGE_EMPTY_POOR`). */
export const JUDGMENT_KINDS: readonly ReplayJudgmentKind[] = ['pgreat', 'great', 'good', 'bad', 'poor', 'empty-poor'];
