import type { ResolvedChart, TempoReversalPoint } from '@be-music/chart-model';
import type { PreparedPlaybackChartData } from './bootstrap.ts';
import type { ConditionalPlay } from './conditional-play.ts';
import type { ChartWithoutObjects } from './every-branch.ts';

/** Where the events of a chart stop: what is due after `freezeSeconds` never comes. */
export interface ChartFreeze {
  /** `Infinity` on a chart that runs to its end. */
  readonly freezeSeconds: number;
}

/**
 * The facts of the chart that a `#CONDITIONAL` branch can change, as the branches in play have them; those of the chart
 * itself when it has no blocks. They change during the play, so read them here each time and keep no copy.
 */
export interface ChartInPlay extends ChartFreeze {
  /** The LR2 negative-BPM reversal (#134). `freezeSeconds` is its second. */
  readonly reversal: TempoReversalPoint | undefined;
  /**
   * LR2 checks this deadline once, immediately after dispatching the reversing event; `undefined` in a play that goes on
   * past the reversal.
   */
  readonly reversalEndSeconds: number | undefined;
  /**
   * The `#EXRANKxx` changes, in time order. A block yet to pick counts as its `#DEFAULT` branch. LR2 applies them, while
   * beatoraja and That-Which-Must-Not-Be-Named keep their initial windows; they are recorded whatever the ruleset, so a
   * replay can be judged again under LR2 with the windows LR2 would have used.
   */
  readonly judgeRankChanges: ReadonlyArray<{ readonly seconds: number; readonly exRankValue: number }>;
  /** One more after each choice that changed what is read here; `undefined` on a chart without blocks. */
  readonly revision: number | undefined;
}

/** A reversal and the deadline a play is checked against there ({@link ChartInPlay.reversalEndSeconds}). */
export interface ReversalInPlay {
  readonly point: TempoReversalPoint | undefined;
  readonly endSeconds?: number | undefined;
}

/**
 * A play's prepared chart without the facts {@link ChartInPlay} holds. Its `resolvedChart` has those of the `#DEFAULT`
 * branches only, so reading one there does not compile, and neither does reading the chart those branches make.
 */
export type SessionPlaybackChart = Omit<PreparedPlaybackChartData, 'resolvedChart' | 'defaultChart'> & {
  readonly resolvedChart: Omit<ChartWithoutObjects, 'reversal' | 'judgeRank'> & {
    readonly judgeRank: Omit<ResolvedChart['judgeRank'], 'changes'>;
  };
};

/** The {@link ChartInPlay} of a play, starting at `start`, and how the branches taken move its reversal. */
export function createChartInPlay(start: {
  readonly reversal: ReversalInPlay;
  readonly readJudgeRankChanges: () => ChartInPlay['judgeRankChanges'];
  readonly conditional: Pick<ConditionalPlay, 'revision'> | undefined;
}): { readonly chart: ChartInPlay; readonly setReversal: (reversal: ReversalInPlay) => void } {
  const { conditional } = start;
  let { reversal } = start;
  return {
    chart: {
      get reversal() {
        return reversal.point;
      },
      get freezeSeconds() {
        return reversal.point?.seconds ?? Infinity;
      },
      get reversalEndSeconds() {
        return reversal.endSeconds;
      },
      get judgeRankChanges() {
        return start.readJudgeRankChanges();
      },
      get revision() {
        return conditional && (conditional.revision ?? 0);
      },
    },
    setReversal: (next) => {
      reversal = next;
    },
  };
}
