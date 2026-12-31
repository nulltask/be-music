import { buildChartOptionTimeline, compileChartGaugeOptions } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { withoutUndefined, type EveryField } from '@be-music/shared-utils/core';
import { resolveChartGaugeType } from '../ruleset/chart-gauge.ts';
import type { resolveChartJudgeOption } from '../ruleset/chart-judge.ts';
import {
  resolveGaugeEndOnFailure,
  resolveRuleset,
  countChartNotes,
  rulesetChartFactsFromChart,
  toRulesetRankTimeline,
  type ResolveRulesetOptions,
  type RulesetConfig,
} from '../ruleset/index.ts';
import type { LeftOutNotes, PracticeRules } from '../ruleset/definitions.ts';
import type { TimedPlayableNote } from '../playable-notes.ts';
import { courseStageCarryCombo, courseStageRulesetOptions } from '../replay/rulesets.ts';
import { resolveAutoScratchChannels, resolveAutoScratchSides } from './auto-scratch.ts';
import type { ChartInPlay, SessionPlaybackChart } from './chart-in-play.ts';
import { isConditionalAlternative } from './conditional-branches.ts';
import { reportResolvedRuleset } from './engine-preparation.ts';
import type { PlayerOptions, PlayerSummary } from './engine-types.ts';
import type { JudgeCoreScore } from './judge-core.ts';
import { createPlayerScore, defineConditionalResults } from './judge-player-score.ts';
import type { SessionChart } from './play-session-chart.ts';
import { isTwoPlayerChart, selectPlaybackChartSide, type SecondPlayer } from './two-player.ts';

/** The ruleset half of a play session (`play-session.ts`): the gauge, the ruleset and each player's score. */

type ChartJudgeOption = ReturnType<typeof resolveChartJudgeOption>;

export interface SessionRulesetInput {
  readonly resolvedJSON: BeMusicJSON;
  readonly playbackChart: SessionPlaybackChart;
  readonly chartInPlay: ChartInPlay;
  readonly options: PlayerOptions;
  readonly replay: boolean;
  /** AUTO SCRATCH in a manual play. */
  readonly autoScratch: boolean;
  readonly chartJudge: ChartJudgeOption;
}

export interface SessionRuleset {
  readonly ruleset: RulesetConfig;
  /** The gauge the chart's GAMELEVEL / EXTRA picks (#845), when it overrides the player's. */
  readonly chartGauge: PlayerOptions['gauge'];
  /** The gauge the play runs on and the replay records. */
  readonly selectedGauge: PlayerOptions['gauge'];
  /** Two players judge one side each. */
  readonly twoPlayer: boolean;
  /** The channels AUTO SCRATCH plays. */
  readonly autoScratchChannels: ReadonlySet<string> | undefined;
  readonly endOnFailure: boolean;
}

/** The ruleset the play judges under, with the facts of the chart (1P's side in a two-player play). */
export function resolveSessionRuleset(input: SessionRulesetInput): SessionRuleset {
  const { playbackChart, options, replay, autoScratch } = input;
  const resolvedChart = playbackChart.resolvedChart;
  // The gauge the play runs on and the replay records: one value, so a re-simulation runs the same gauge. A host that
  // only declared it for the log (`recordReplay.gauge`) gets it played too.
  // A chart's GAMELEVEL / EXTRA (#845) wins over the player's gauge pick, outside a course (which keeps its course gauge),
  // PRACTICE (which sets its own) and a replay (whose recorded gauge already is the one played).
  const chartGauge =
    options.course === undefined && options.practice === undefined && !replay
      ? resolveChartGaugeType(
          compileChartGaugeOptions(buildChartOptionTimeline(resolvedChart.source, resolvedChart.timing)),
          options.judgeRuleset ?? 'lr2',
        )
      : undefined;
  const selectedGauge = chartGauge ?? options.gauge ?? options.recordReplay?.gauge;
  if (
    options.judgeAlgorithm !== undefined &&
    options.judgeAlgorithm !== 'combo' &&
    options.judgeRuleset !== 'beatoraja'
  ) {
    throw new RangeError('Selectable judgment algorithms belong to beatoraja 0.8.9.');
  }
  // Two players judge one side each: each side's notes make its own judgment count and TOTAL.
  const twoPlayer = isTwoPlayerChart(playbackChart);
  // The notes AUTO SCRATCH plays, for a ruleset that leaves them out of the count (plugout).
  const autoScratchChannels = autoScratch
    ? resolveAutoScratchChannels(
        resolveAutoScratchSides(options),
        playbackChart.laneBindings.filter((binding) => binding.isScratch).map((binding) => binding.channel),
      )
    : undefined;
  const judging = resolvePlayerJudging(input, autoScratchChannels, {
    chart: twoPlayer ? selectPlaybackChartSide(playbackChart, 1) : playbackChart,
    gauge: selectedGauge,
  });
  reportResolvedRuleset(options, judging.ruleset);
  return { ...judging, chartGauge, selectedGauge, twoPlayer, autoScratchChannels };
}

/** What a player has of their own in how a play judges them. The rest is the play's, and so the same for both players. */
interface JudgedPlayer {
  /** The chart with the notes the player judges. */
  readonly chart: SessionPlaybackChart;
  readonly gauge: PlayerOptions['gauge'];
}

/**
 * The ruleset one player of the play is judged under, and whether an empty gauge ends their judging. An option the
 * rulesets learn does not compile until it is given a value here and where a replay is judged again
 * (`resolveRulesetConfig`).
 */
function resolvePlayerJudging(
  { resolvedJSON, chartInPlay, chartJudge, options }: SessionRulesetInput,
  autoScratchChannels: ReadonlySet<string> | undefined,
  { chart, gauge }: JudgedPlayer,
): Pick<SessionRuleset, 'ruleset' | 'endOnFailure'> {
  const ruleset = resolvePlayRuleset(
    chartInPlay,
    rulesetChartFactsFromChart(resolvedJSON, chart, chartInPlay.judgeRankChanges, options.stageRanks),
    options.judgeRuleset ?? 'lr2',
    withoutUndefined<ResolveRulesetOptions>({
      ...countLeftOutNotes(resolvedJSON, chart.scorableNotes, chart.resolvedChart, autoScratchChannels),
      bmsonTotalMode: options.bmsonTotalMode,
      // A play runs on the player's pick, which each ruleset reads as one of its own gauges.
      gauge: undefined,
      selectedGauge: gauge,
      gaugeAutoShift: options.gaugeAutoShift,
      bottomShiftableGauge: options.bottomShiftableGauge,
      judgeWindowOverrideMs: options.judgeWindowMs,
      judgeAlgorithm: options.judgeAlgorithm,
      customJudge: options.customJudge,
      lr2Gambol: options.lr2Gambol === 1 || options.lr2Gambol === 2 ? options.lr2Gambol : undefined,
      // PRACTICE and a course have one player.
      practice: options.practice && resolvePracticeRules(options.practice, resolvedJSON, chart, autoScratchChannels),
      course: options.course && courseStageRulesetOptions(options.course),
      chartJudge: chartJudge.chartJudge,
      strictMine: chartJudge.strictMine,
    }),
  );
  return {
    ruleset,
    endOnFailure: resolveGaugeEndOnFailure(
      options.gaugeAutoShift,
      options.endOnFailure,
      options.course === undefined ? ruleset.gaugeSource : undefined,
    ),
  };
}

/**
 * {@link resolveRuleset}, with the windows on the `#EXRANKxx` changes of the `#CONDITIONAL` branches in play: worked out
 * again each time a branch changes them.
 */
function resolvePlayRuleset(
  chartInPlay: ChartInPlay,
  ...[facts, rulesetId, options]: Parameters<typeof resolveRuleset>
): RulesetConfig {
  const ruleset = resolveRuleset(facts, rulesetId, options);
  let { revision } = chartInPlay;
  if (revision === undefined) return ruleset;
  let changes = chartInPlay.judgeRankChanges;
  let { windowsAt } = ruleset;
  return {
    ...ruleset,
    windowsAt: (timeUs) => {
      if (revision !== chartInPlay.revision) {
        revision = chartInPlay.revision;
        const next = chartInPlay.judgeRankChanges;
        if (next !== changes) {
          changes = next;
          const timeline = toRulesetRankTimeline(changes);
          const judgeRank = { ...facts.judgeRank, timeline };
          ({ windowsAt } = resolveRuleset({ ...facts, judgeRank }, rulesetId, options));
        }
      }
      return windowsAt(timeUs);
    },
  };
}

/** A PRACTICE play's own gauge, TOTAL and judge rank over the notes of its whole chart. */
function resolvePracticeRules(
  { gauge, startGauge, gaugeCategory, total, judgeRank }: NonNullable<PlayerOptions['practice']>,
  json: BeMusicJSON,
  { practiceSourceNotes = [], resolvedChart }: Pick<SessionPlaybackChart, 'practiceSourceNotes' | 'resolvedChart'>,
  autoScratchChannels: ReadonlySet<string> | undefined,
): PracticeRules {
  return withoutUndefined<PracticeRules>({
    sourceNotes: countChartNotes({
      scorableNotes: practiceSourceNotes,
      conditionalBlocks: json.prepared?.conditionalBlocks,
      lnMode: resolvedChart.lnMode,
    }),
    sourceLeftOut: withoutUndefined<LeftOutNotes>(
      countLeftOutNotes(json, practiceSourceNotes, resolvedChart, autoScratchChannels),
    ),
    gauge,
    startGauge,
    gaugeCategory,
    total,
    judgeRank,
  });
}

export interface SessionScores {
  /** The 1P player's score and gauge; `score.summary` is the play's summary. */
  readonly score: JudgeCoreScore;
  readonly summary: PlayerSummary;
  /** Puts both players' scores back to the play's start. */
  readonly resetScore: () => void;
  readonly secondPlayer: SecondPlayer | undefined;
}

/**
 * Each player's score: the 1P player's on the session's ruleset, and the 2P player's of a two-player play. `conditionals`
 * holds each player's `#CONDITIONAL` blocks, when the play evaluates them.
 */
export function createSessionScores(
  input: SessionRulesetInput,
  resolved: SessionRuleset,
  conditionals: Pick<SessionChart, 'conditional' | 'conditional2P'>,
): SessionScores {
  const { options, playbackChart } = input;
  const courseCarry = options.course !== undefined ? courseStageCarryCombo(options.course) : undefined;
  const { score, summary, resetScore: resetPrimaryScore } = createPlayerScore(resolved.ruleset, courseCarry);
  const secondPlayer: SecondPlayer | undefined = resolved.twoPlayer
    ? {
        ...createSecondPlayer(input, resolved),
        ...(conditionals.conditional2P !== undefined ? { conditional: conditionals.conditional2P } : {}),
      }
    : undefined;
  if (secondPlayer !== undefined) summary.secondPlayer = secondPlayer.summary;
  if (conditionals.conditional !== undefined) {
    defineConditionalResults(
      { ruleset: resolved.ruleset, score },
      readConditionalChart(secondPlayer === undefined ? playbackChart : selectPlaybackChartSide(playbackChart, 1)),
      conditionals.conditional,
      resolved.autoScratchChannels,
    );
  }
  if (secondPlayer?.conditional !== undefined) {
    defineConditionalResults(
      secondPlayer,
      readConditionalChart(selectPlaybackChartSide(playbackChart, 2)),
      secondPlayer.conditional,
      resolved.autoScratchChannels,
    );
  }
  return {
    score,
    summary,
    secondPlayer,
    resetScore: () => {
      resetPrimaryScore();
      secondPlayer?.resetScore();
    },
  };
}

function readConditionalChart({
  scorableNotes,
  resolvedChart: { lnMode },
}: SessionPlaybackChart): Parameters<typeof defineConditionalResults>[1] {
  return { scorableNotes, lnMode };
}

/** The 2P player of a two-player play: its own gauge (`gauge2P`) on its own side's notes. */
function createSecondPlayer(
  input: SessionRulesetInput,
  { chartGauge, selectedGauge, autoScratchChannels }: SessionRuleset,
): SecondPlayer {
  const gauge = chartGauge ?? input.options.gauge2P ?? selectedGauge;
  const chart = selectPlaybackChartSide(input.playbackChart, 2);
  const judging = resolvePlayerJudging(input, autoScratchChannels, { chart, gauge });
  const { score, summary, resetScore } = createPlayerScore(judging.ruleset, undefined);
  return { ...judging, score, summary, resetScore, ...(gauge !== undefined ? { gauge } : {}) };
}

/**
 * The ones of `scorableNotes` left out of plugout's note count: those AUTO SCRATCH plays, and the judged LRX chain notes
 * that start their lane, unless AUTO SCRATCH already leaves them out. They are taken out of the chart's count, which
 * holds only the `#DEFAULT` branches of its `#CONDITIONAL` blocks, so the other branches' are not counted.
 */
function countLeftOutNotes(
  json: BeMusicJSON,
  scorableNotes: readonly TimedPlayableNote[],
  { lnMode }: Pick<SessionPlaybackChart['resolvedChart'], 'lnMode'>,
  autoScratchChannels: ReadonlySet<string> | undefined,
): EveryField<LeftOutNotes> {
  const conditionalBlocks = json.prepared?.conditionalBlocks;
  const autoScratch: TimedPlayableNote[] = [];
  const uncounted: TimedPlayableNote[] = [];
  for (const note of scorableNotes) {
    if (isConditionalAlternative(note.event, conditionalBlocks)) continue;
    if (autoScratchChannels?.has(note.channel) === true) autoScratch.push(note);
    else if (note.event.lrx?.chain === true) uncounted.push(note);
  }
  const count = (notes: readonly TimedPlayableNote[]) =>
    notes.length > 0 ? countChartNotes({ scorableNotes: notes, conditionalBlocks, lnMode }) : undefined;
  return { autoScratchNotes: count(autoScratch), uncountedNotes: count(uncounted) };
}
