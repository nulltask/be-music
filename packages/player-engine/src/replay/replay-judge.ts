import { resolveAutoScratchChannels } from '../core/auto-scratch.ts';
import {
  advanceJudgeCoreReplay,
  createJudgeCoreReplay,
  createJudgeCoreState,
  runJudgeCoreStep,
  type JudgeCoreEffect,
  type JudgeCoreScore,
} from '../core/judge-core.ts';
import type { ScoredJudgment } from '../core/judge-core-types.ts';
import { createPlayerScore, defineConditionalResults, resolveFullComboVerdict } from '../core/judge-player-score.ts';
import type { RulesetConfig } from '../ruleset/definitions.ts';
import { resolveReplayQuitUs } from './end.ts';
import type { BeMusicReplay, ReplayRulesetResult } from './format.ts';
import type { ReplayJudgmentKind, ReplayJudgmentObserver } from './judgment-event.ts';
import { createReplayConditionalPlay } from './replay-conditional-play.ts';
import { createReplayJudgeNotes, type ReplayJudgeNotes } from './replay-judge-notes.ts';
import { buildRulesetResult } from './ruleset-result.ts';
import { courseStageCarryCombo } from './rulesets.ts';
import { resolveScratchChannels } from './scratch-channels.ts';
import { toMicroseconds } from '../microseconds.ts';

/**
 * Re-judges a replay with the judge core that judged the play (ADR 0078): the core is given the notes, the inputs and the
 * settings the replay holds, and nothing of how a note is judged is written here a second time.
 */

export interface ReplayJudgeOptions {
  /** Judging stops the moment a survival gauge empties. */
  readonly endOnFailure: boolean;
  readonly onJudgment?: ReplayJudgmentObserver | undefined;
  /** Hears the chart µs of the judgment that empties a survival gauge and so ends the judging, once. */
  readonly onFailure?: ((atUs: number) => void) | undefined;
  /** Replaces the score's gauge: hears the time of each judgment that is scored. */
  readonly gauges?: ReplayGaugeTracks | undefined;
  /** Hears the notes as the judging left them: where they are and which are in play. */
  readonly onNotes?: ((notes: ReplayJudgeNotes) => void) | undefined;
  /** The player of a two-player play whose notes and inputs the replay has. */
  readonly player?: 1 | 2 | undefined;
}

/** Gauges that run side by side on one re-judging, whose judgments none of them changes. */
export interface ReplayGaugeTracks extends Pick<
  JudgeCoreScore,
  'applyGaugeJudge' | 'applyGaugeDelta' | 'applyGaugeTick' | 'drainGaugeToZero'
> {
  readonly onJudgment: (atUs: number) => void;
}

const JUDGMENT_KINDS: Readonly<Record<ScoredJudgment['kind'], ReplayJudgmentKind>> = {
  PERFECT: 'pgreat',
  GREAT: 'great',
  GOOD: 'good',
  BAD: 'bad',
  POOR: 'poor',
  EMPTY_POOR: 'empty-poor',
};

/** Judges `replay` (one player's side of it) under `ruleset`. */
export function judgeReplay(
  replay: BeMusicReplay,
  ruleset: RulesetConfig,
  options: ReplayJudgeOptions,
): ReplayRulesetResult {
  const { chart, play } = replay;
  const { score, summary } = createPlayerScore(
    ruleset,
    play.course === undefined ? undefined : courseStageCarryCombo(play.course),
  );
  const { gauges, onFailure, onJudgment } = options;
  if (gauges !== undefined) {
    const { onJudgment: _heard, ...applied } = gauges;
    Object.assign(score, applied);
  }
  const inputs = createJudgeCoreReplay(replay.inputs, play.inputSources);
  // When a judgment is made: at the input it answers, at the block an input waited for, or as time falls due, which is
  // in the step to the microsecond after.
  const toHeardUs = (): number => {
    const steppedUs = toMicroseconds(state.advancedThroughSeconds);
    if (state.judgesWaitingInput) return steppedUs;
    return steppedUs > inputs.judgedThroughUs ? steppedUs - 1 : steppedUs;
  };
  if (onJudgment !== undefined || gauges !== undefined) {
    score.onJudgment = (judgment) => {
      const atUs = toHeardUs();
      gauges?.onJudgment(atUs);
      onJudgment?.({
        atUs,
        judgment: JUDGMENT_KINDS[judgment.kind],
        channel: judgment.channel,
        ...(judgment.note !== undefined ? { noteTimeUs: toMicroseconds(judgment.note.seconds) } : {}),
        settlesNote: judgment.settlesNote,
        ...(judgment.signedDeltaMs !== undefined ? { deltaUs: 0 - Math.round(judgment.signedDeltaMs * 1000) } : {}),
        combo: score.scoreTracker.combo,
        maxCombo: score.scoreTracker.maxCombo,
        exScore: summary.exScore,
        gauge: gaugePercent(summary.gauge),
        ...(summary.judgedNotes !== undefined ? { judgedNotes: summary.judgedNotes } : {}),
      });
    };
  }
  let failed = false;
  const emit = (effect: JudgeCoreEffect): void => {
    if (failed || effect.kind !== 'gauge' || !options.endOnFailure || summary.gauge?.failedMidPlay !== true) return;
    failed = true;
    onFailure?.(toHeardUs());
  };

  const scratchChannels = resolveScratchChannels(chart.laneMode);
  const { conditionalBlocks: blocks } = chart;
  const recorded = blocks && createReplayConditionalPlay(chart, blocks, options.player);
  const notes = recorded?.notes ?? createReplayJudgeNotes(chart);
  const autoPlay = play.mode === 'auto';
  const autoChannels = autoPlay
    ? new Set(notes.scorableNotes.map(({ channel }) => channel))
    : resolveAutoScratchChannels(play.autoScratch, scratchChannels);
  // An AUTO play judges what AUTO SCRATCH only sounds under plugout.
  const judged = autoPlay ? { ...ruleset, autoScratchUnjudged: false as const } : ruleset;
  const { scorableNotes, landmineNotes } = notes;
  if (recorded !== undefined)
    defineConditionalResults(
      { ruleset: judged, score },
      { scorableNotes, lnMode: chart.lnMode },
      recorded.conditional,
      autoChannels,
    );
  const reversalUs = chart.reversalActivationUs ?? chart.reversalTimeUs;
  const state = createJudgeCoreState(
    {
      ruleset: judged,
      scorableNotes,
      landmineNotes,
      // The replay is judged, not sounded or drawn: its notes that only do that are left out, and a mine's damage is
      // the one it recorded.
      invisibleNotes: [],
      dummyNotes: undefined,
      freeZoneNotes: undefined,
      laneSoundNotes: [],
      wavResources: {},
      landmineSampleKeys: undefined,
      idBase: 36,
      sourceFormat: 'bms',
      mineDamageBase: 36,
      omitTraceEffects: true,
      scratchChannels,
      autoScratch: autoPlay || play.autoScratch.p1 || play.autoScratch.p2,
      autoScratchChannels: autoChannels,
      anyKey: play.anyKey === true && !autoPlay,
      judgeMsPerChartSecond: 1000,
      startSeconds: 0 - (play.openingMeasureUs ?? 0) / 1e6,
      // PRACTICE records no replay.
      practiceFromSeconds: undefined,
      get reversalSeconds() {
        if (recorded !== undefined) return recorded.readReversalSeconds();
        return chart.reversalTimeUs === undefined ? undefined : chart.reversalTimeUs / 1e6;
      },
      reversalAnchor: reversalUs === undefined ? undefined : { seconds: reversalUs / 1e6 },
      conditional: recorded?.conditional,
      endOnFailure: options.endOnFailure,
    },
    score,
  );
  const quitUs = resolveReplayQuitUs(play.end);
  const lastUs = inputs.events.at(-1)?.timeUs;
  // A finished play took every block it could.
  const lastBlockUs = blocks?.reduce(
    (last, { branch, timeUs }) => (branch === undefined ? last : Math.max(last, timeUs)),
    Number.NEGATIVE_INFINITY,
  );
  const untilUs = quitUs ?? maxOf(lastUs, lastBlockUs);
  if (untilUs !== undefined) advanceJudgeCoreReplay(state, inputs, untilUs / 1e6, emit);
  // One that stopped past the reversal ends as a finished play does: a release still in its margin is settled.
  const finished =
    quitUs === undefined ||
    (play.end.reason === 'quit-after-reversal' && chart.reversalTimeUs !== undefined && quitUs >= chart.reversalTimeUs);
  runJudgeCoreStep(state, finished ? { kind: 'finish', totalSeconds: (untilUs ?? 0) / 1e6 } : { kind: 'abort' }, emit);
  options.onNotes?.(notes);

  const verdict = recorded === undefined ? resolveFullComboVerdict(ruleset, summary, score.scoreTracker) : undefined;
  if (verdict !== undefined) summary.fullCombo = verdict;
  return buildRulesetResult(ruleset.id, summary, {
    maxCombo: score.scoreTracker.maxCombo,
    emptyPoor: summary.emptyPoor,
    gauge: ruleset.gauge.id,
    score: ruleset.moneyScore || ruleset.plugoutScore === true,
  });
}

function maxOf(left: number | undefined, right: number | undefined): number | undefined {
  if (left === undefined || right === undefined) return left ?? right;
  return Math.max(left, right);
}

function gaugePercent(gauge: { readonly current: number; readonly max: number } | undefined): number {
  if (gauge === undefined) return 0;
  return gauge.max === 100 ? gauge.current : gauge.max > 0 ? (gauge.current / gauge.max) * 100 : 0;
}
