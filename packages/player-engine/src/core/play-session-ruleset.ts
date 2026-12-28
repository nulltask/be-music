import { buildChartOptionTimeline, compileChartGaugeOptions, type ResolvedChart } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { resolveChartGaugeType } from '../ruleset/chart-gauge.ts';
import type { resolveChartJudgeOption } from '../ruleset/chart-judge.ts';
import { countRulesetNotesOf } from '../ruleset/facts.ts';
import {
  resolveGaugeEndOnFailure,
  resolveRuleset,
  rulesetChartFactsFromChart,
  toRulesetRankTimeline,
  type RulesetChartFacts,
  type RulesetConfig,
} from '../ruleset/index.ts';
import type { TimedPlayableNote } from '../playable-notes.ts';
import { courseStageCarryCombo, courseStageRulesetOptions } from '../replay/rulesets.ts';
import { resolveAutoScratchChannels } from './auto-scratch.ts';
import { createInitialPlayerSummary } from './bootstrap.ts';
import type { ChartInPlay, SessionPlaybackChart } from './chart-in-play.ts';
import { isConditionalAlternative } from './conditional-branches.ts';
import { isConditionalFullCombo } from './conditional-full-combo.ts';
import { createConditionalNoteCounter } from './conditional-note-count.ts';
import type { ConditionalPlay } from './conditional-play.ts';
import { reportResolvedRuleset } from './engine-preparation.ts';
import type { PlayerOptions, PlayerSummary } from './engine-types.ts';
import type { JudgeCoreScore } from './judge-core.ts';
import type { SessionChart } from './play-session-chart.ts';
import { createScoreTracker } from './scoring.ts';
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
  const { resolvedJSON, playbackChart, options, replay, autoScratch, chartInPlay, chartJudge } = input;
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
  const factsChart = twoPlayer ? selectPlaybackChartSide(playbackChart, 1) : playbackChart;
  // The notes AUTO SCRATCH plays, for a ruleset that leaves them out of the count (plugout).
  const autoScratchChannels = autoScratch
    ? resolveAutoScratchChannels(
        options,
        playbackChart.laneBindings.filter((binding) => binding.isScratch).map((binding) => binding.channel),
      )
    : undefined;
  const ruleset = resolvePlayRuleset(
    chartInPlay,
    withBeatorajaRules(
      rulesetChartFactsFromChart(resolvedJSON, factsChart, chartInPlay.judgeRankChanges, options.stageRanks),
      options,
    ),
    options.judgeRuleset ?? 'lr2',
    {
      ...leftOutNotesOptions(resolvedJSON, factsChart.scorableNotes, autoScratchChannels, resolvedChart.lnMode),
      ...judgingOptions(options),
      bmsonTotalMode: options.bmsonTotalMode,
      ...practiceRulesetOption(options, playbackChart),
      ...(selectedGauge !== undefined ? { selectedGauge } : {}),
      ...(options.bottomShiftableGauge !== undefined ? { bottomShiftableGauge: options.bottomShiftableGauge } : {}),
      ...(options.gaugeAutoShift !== undefined ? { gaugeAutoShift: options.gaugeAutoShift } : {}),
      ...(options.judgeWindowMs !== undefined ? { judgeWindowOverrideMs: options.judgeWindowMs } : {}),
      ...(options.course !== undefined ? { course: courseStageRulesetOptions(options.course) } : {}),
      ...chartJudge,
    },
  );
  reportResolvedRuleset(options, ruleset);
  const endOnFailure = resolveGaugeEndOnFailure(
    options.gaugeAutoShift,
    options.endOnFailure,
    options.course === undefined ? ruleset.gaugeSource : undefined,
  );
  return { ruleset, chartGauge, selectedGauge, twoPlayer, autoScratchChannels, endOnFailure };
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

/** The facts with the beatoraja release a replay was played by, which every ruleset's beatoraja gauges read. */
function withBeatorajaRules(
  facts: RulesetChartFacts,
  { beatorajaRules }: Pick<PlayerOptions, 'beatorajaRules'>,
): RulesetChartFacts {
  return beatorajaRules === undefined ? facts : { ...facts, beatorajaRules };
}

/** The player's options for how a press is judged, which a two-player play uses for both sides. */
function judgingOptions(
  options: Pick<PlayerOptions, 'customJudge' | 'judgeAlgorithm' | 'lr2Gambol'>,
): Pick<NonNullable<Parameters<typeof resolveRuleset>[2]>, 'customJudge' | 'judgeAlgorithm' | 'lr2Gambol'> {
  return {
    ...(options.judgeAlgorithm !== undefined ? { judgeAlgorithm: options.judgeAlgorithm } : {}),
    ...(options.customJudge !== undefined ? { customJudge: options.customJudge } : {}),
    ...(options.lr2Gambol === 1 || options.lr2Gambol === 2 ? { lr2Gambol: options.lr2Gambol } : {}),
  };
}

/** A PRACTICE play's own gauge, TOTAL and judge rank over the notes of its whole chart. */
function practiceRulesetOption(
  options: Pick<PlayerOptions, 'practice'>,
  playbackChart: Pick<SessionPlaybackChart, 'practiceSourceNotes'>,
): { practice?: NonNullable<Parameters<typeof resolveRuleset>[2]>['practice'] } {
  const practice = options.practice;
  if (practice === undefined) return {};
  return {
    practice: {
      sourceNotes: playbackChart.practiceSourceNotes ?? { normal: 0, long: { 1: 0, 2: 0, 3: 0, 4: 0 } },
      gauge: practice.gauge,
      startGauge: practice.startGauge,
      ...(practice.gaugeCategory !== undefined ? { gaugeCategory: practice.gaugeCategory } : {}),
      ...(practice.total !== undefined ? { total: practice.total } : {}),
      ...(practice.judgeRank !== undefined ? { judgeRank: practice.judgeRank } : {}),
    },
  };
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
        ...createSecondPlayer(
          input.resolvedJSON,
          playbackChart,
          input.chartInPlay,
          options,
          resolved.selectedGauge,
          resolved.chartGauge,
          input.chartJudge,
          resolved.autoScratchChannels,
          playbackChart.resolvedChart.lnMode,
        ),
        ...(conditionals.conditional2P !== undefined ? { conditional: conditionals.conditional2P } : {}),
      }
    : undefined;
  if (secondPlayer !== undefined) summary.secondPlayer = secondPlayer.summary;
  if (conditionals.conditional !== undefined) {
    defineConditionalResults(
      { ruleset: resolved.ruleset, score },
      secondPlayer === undefined ? playbackChart : selectPlaybackChartSide(playbackChart, 1),
      conditionals.conditional,
      resolved.autoScratchChannels,
    );
  }
  if (secondPlayer?.conditional !== undefined) {
    defineConditionalResults(
      secondPlayer,
      selectPlaybackChartSide(playbackChart, 2),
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

/**
 * Makes the summary of a player whose chart has `#CONDITIONAL` blocks show what its note count cannot tell, read live as
 * its combos are: how many judgments the play has to make ({@link createConditionalNoteCounter}) and whether it is a full
 * combo so far ({@link isConditionalFullCombo}).
 */
function defineConditionalResults(
  player: Pick<SecondPlayer, 'ruleset' | 'score'>,
  chart: SessionPlaybackChart,
  conditional: ConditionalPlay,
  autoScratchChannels: ReadonlySet<string> | undefined,
): void {
  const { summary, scoreTracker } = player.score;
  const { autoScratchUnjudged, comboBreaksOnEmptyPoor, noteCount, oneMissPerNote } = player.ruleset;
  const notes = {
    conditional,
    scorableNotes: chart.scorableNotes,
    ...(autoScratchUnjudged === true && autoScratchChannels !== undefined
      ? { uncountedChannels: autoScratchChannels }
      : {}),
  };
  const playedNoteCount = createConditionalNoteCounter({
    ...notes,
    chartLNMode: chart.resolvedChart.lnMode,
    noteCount,
  });
  const facts = { ...notes, playedNoteCount, summary, oneMissPerNote };
  Object.defineProperties(summary, {
    playedNoteCount: { get: playedNoteCount, enumerable: true, configurable: true },
    fullCombo: {
      get: () => isConditionalFullCombo(comboBreaksOnEmptyPoor ? { ...facts, combo: scoreTracker.combo } : facts),
      enumerable: true,
      configurable: true,
    },
  });
}

/** A player's score and gauge on `ruleset`, and how to put them back to the play's start. */
function createPlayerScore(
  ruleset: RulesetConfig,
  courseCarry: ReturnType<typeof courseStageCarryCombo> | undefined,
): { score: JudgeCoreScore; summary: PlayerSummary; resetScore: () => void } {
  const { reset: resetSummary, ...initialSummary } = createInitialPlayerSummary(ruleset, ruleset.noteCount);
  const score: JudgeCoreScore = {
    ...initialSummary,
    scoreTracker: createScoreTracker({
      moneyScore: ruleset.moneyScore,
      plugoutScore: ruleset.plugoutScore === true,
      ...(courseCarry !== undefined ? { course: courseCarry } : {}),
    }),
  };
  const summary: PlayerSummary = score.summary;
  const tracker = score.scoreTracker;
  // The summary reads the combos off the tracker the judges update, so it always shows the live ones.
  Object.defineProperties(summary, {
    combo: { get: () => tracker.combo, enumerable: true, configurable: true },
    maxCombo: { get: () => tracker.maxCombo, enumerable: true, configurable: true },
  });
  if (tracker.course !== undefined) {
    // The same object the tracker updates, so the summary always shows the live course combo.
    summary.course = tracker.course;
  }
  return {
    score,
    summary,
    resetScore: () => {
      resetSummary();
      tracker.combo = 0;
      tracker.maxCombo = 0;
      if (tracker.course !== undefined && courseCarry !== undefined) {
        tracker.course.combo = courseCarry.combo;
        tracker.course.maxCombo = Math.max(courseCarry.maxCombo, courseCarry.combo);
      }
    },
  };
}

/** The 2P player of a two-player play: its own gauge (`gauge2P`) on its own side's notes. */
function createSecondPlayer(
  resolvedJSON: BeMusicJSON,
  playbackChart: SessionPlaybackChart,
  chartInPlay: ChartInPlay,
  options: PlayerOptions,
  selectedGauge: PlayerOptions['gauge'],
  chartGauge: PlayerOptions['gauge'],
  chartJudge: ChartJudgeOption,
  autoScratchChannels: ReadonlySet<string> | undefined,
  chartLNMode: ResolvedChart['lnMode'],
): SecondPlayer {
  const gauge = chartGauge ?? options.gauge2P ?? selectedGauge;
  const side = selectPlaybackChartSide(playbackChart, 2);
  const ruleset = resolvePlayRuleset(
    chartInPlay,
    withBeatorajaRules(rulesetChartFactsFromChart(resolvedJSON, side, chartInPlay.judgeRankChanges), options),
    options.judgeRuleset ?? 'lr2',
    {
      ...leftOutNotesOptions(resolvedJSON, side.scorableNotes, autoScratchChannels, chartLNMode),
      // How a press is judged is the play's too: both players' presses are judged alike.
      ...judgingOptions(options),
      bmsonTotalMode: options.bmsonTotalMode,
      ...(gauge !== undefined ? { selectedGauge: gauge } : {}),
      // Gauge auto-shift is the play's, so the second player's gauge shifts as the first's does (and as a replay of
      // either side re-simulates it).
      ...(options.bottomShiftableGauge !== undefined ? { bottomShiftableGauge: options.bottomShiftableGauge } : {}),
      ...(options.gaugeAutoShift !== undefined ? { gaugeAutoShift: options.gaugeAutoShift } : {}),
      ...(options.judgeWindowMs !== undefined ? { judgeWindowOverrideMs: options.judgeWindowMs } : {}),
      ...chartJudge,
    },
  );
  const { score, summary, resetScore } = createPlayerScore(ruleset, undefined);
  return {
    ruleset,
    score,
    summary,
    resetScore,
    endOnFailure: resolveGaugeEndOnFailure(
      options.gaugeAutoShift,
      options.endOnFailure,
      options.course === undefined ? ruleset.gaugeSource : undefined,
    ),
    ...(gauge !== undefined ? { gauge } : {}),
  };
}

/**
 * The notes a play leaves out of plugout's note count, as ruleset options: those AUTO SCRATCH plays, and the judged LRX
 * chain notes that start their lane, unless AUTO SCRATCH already leaves them out. They are taken out of the chart's
 * count, which holds only the `#DEFAULT` branches of its `#CONDITIONAL` blocks, so the other branches' are not counted.
 */
function leftOutNotesOptions(
  json: BeMusicJSON,
  notes: readonly TimedPlayableNote[],
  autoScratchChannels: ReadonlySet<string> | undefined,
  chartLNMode: ResolvedChart['lnMode'],
): Pick<NonNullable<Parameters<typeof resolveRuleset>[2]>, 'autoScratchNotes' | 'uncountedNotes'> {
  const autoScratch: TimedPlayableNote[] = [];
  const uncounted: TimedPlayableNote[] = [];
  for (const note of notes) {
    if (isConditionalAlternative(note.event, json.bms.conditionalBlocks)) continue;
    if (autoScratchChannels?.has(note.channel) === true) autoScratch.push(note);
    else if (note.event.lrx?.chain === true) uncounted.push(note);
  }
  return {
    ...(autoScratch.length > 0 ? { autoScratchNotes: countRulesetNotesOf(autoScratch, chartLNMode) } : {}),
    ...(uncounted.length > 0 ? { uncountedNotes: countRulesetNotesOf(uncounted, chartLNMode) } : {}),
  };
}
