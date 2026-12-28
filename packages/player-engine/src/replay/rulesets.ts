/**
 * Replay adapter over the shared ruleset definitions.
 *
 * The tables themselves live in `../ruleset/` so the live engine and the simulator share one source of truth;
 * this module only turns a {@link BeMusicReplay} into the neutral {@link RulesetChartFacts} the tables take, and
 * re-exports the ruleset surface the replay API has always exposed.
 */
import { CURRENT_BEATORAJA_RULES } from '../ruleset/beatoraja-rules.ts';
import { judgedZoneLane } from '../ruleset/judged-zone.ts';
import { resolveAutoScratchChannels } from '../core/auto-scratch.ts';
import { resolveChartJudgeOption } from '../ruleset/chart-judge.ts';
import { resolveScratchChannels } from './scratch-channels.ts';
import {
  resolveRuleset,
  type RulesetChartFacts,
  type RulesetConfig,
  type RulesetNoteCounts,
} from '../ruleset/index.ts';
import {
  countBaseNotes,
  createEmptyRulesetNoteCounts,
  mapLongNoteCounts,
  type RulesetNoteTally,
} from '../ruleset/facts.ts';
import { resolveReplayBeatorajaRules } from './beatoraja-rules.ts';
import { hasNativeLongNotes, legacyLongNoteMode, withJudgedLongNotes } from './legacy-long-notes.ts';
import { isReplayDefaultNote, type BeMusicReplay, type ReplayCourseStage, type ReplayGaugeNotes } from './format.ts';
import type { RulesetId, ResolveRulesetOptions, RulesetCourseOptions } from '../ruleset/index.ts';

export * from '../ruleset/index.ts';

/** Derives the chart facts from a recorded replay: its notes by their own kinds, whatever ruleset reads them. */
export function rulesetChartFactsFromReplay(replay: BeMusicReplay): RulesetChartFacts {
  const chart = replay.chart;
  const counts = createEmptyRulesetNoteCounts();
  for (const note of chart.notes) {
    if (!isReplayDefaultNote(note, chart.conditionalBlocks)) continue;
    if (note.type === 'normal') {
      counts.normal += 1;
    } else if (note.type === 'long') {
      counts.long[note.lnMode ?? chart.lnMode] += 1;
    }
  }
  return createChartFacts(replay, counts);
}

function createChartFacts(replay: BeMusicReplay, notes: RulesetNoteCounts): RulesetChartFacts {
  const chart = replay.chart;
  const facts: RulesetChartFacts = {
    sourceFormat: chart.sourceFormat,
    laneMode: chart.laneMode,
    lnMode: chart.lnMode,
    judgeRank: chart.judgeRank,
    notes,
  };
  if (chart.totalUnit !== undefined) facts.totalUnit = chart.totalUnit;
  if (chart.total !== undefined) facts.total = chart.total;
  const beatorajaRules = resolveReplayBeatorajaRules(replay.play);
  if (beatorajaRules !== CURRENT_BEATORAJA_RULES) facts.beatorajaRules = beatorajaRules;
  return facts;
}

/** Shared empty set for plays without AUTO SCRATCH. */
const NO_CHANNELS: ReadonlySet<string> = new Set();

function tallyCounts(tally: RulesetNoteTally): RulesetNoteCounts | undefined {
  return countBaseNotes(tally) > 0 ? tally : undefined;
}

/**
 * The notes a recorded play's gauge values are resolved with, by the notes' own kinds and counted in one pass: every
 * scorable note, those AUTO SCRATCH played in a manual play, and those plugout leaves out of its count
 * (`ReplayNote.uncounted`) other than AUTO SCRATCH's.
 */
export function countReplayGaugeNotes(replay: BeMusicReplay): ReplayGaugeNotes {
  const chart = replay.chart;
  const auto =
    replay.play.mode === 'auto'
      ? NO_CHANNELS
      : resolveAutoScratchChannels(replay.play, resolveScratchChannels(chart.laneMode));
  const all = createEmptyRulesetNoteCounts();
  const autoScratch = createEmptyRulesetNoteCounts();
  const uncounted = createEmptyRulesetNoteCounts();
  for (const note of chart.notes) {
    // A judged FREE ZONE is one note of its scratch lane, and its inner notes are not counted.
    if (note.zoneInner === true) continue;
    // The play counted its `#CONDITIONAL` chart with the `#DEFAULT` branches, whichever it went on to take.
    if (!isReplayDefaultNote(note, chart.conditionalBlocks)) continue;
    const lane = note.zone === true ? (judgedZoneLane(note.channel) ?? note.channel) : note.channel;
    let tally: RulesetNoteTally | undefined;
    if (auto.size > 0 && auto.has(lane)) tally = autoScratch;
    else if (note.uncounted === true) tally = uncounted;
    if (note.type === 'normal' || note.zone === true) {
      all.normal += 1;
      if (tally !== undefined) tally.normal += 1;
    } else if (note.type === 'long') {
      const mode = note.lnMode ?? chart.lnMode;
      all.long[mode] += 1;
      if (tally !== undefined) tally.long[mode] += 1;
    }
  }
  const autoScratchNotes = tallyCounts(autoScratch);
  const uncountedNotes = tallyCounts(uncounted);
  return {
    all,
    ...(autoScratchNotes !== undefined ? { autoScratch: autoScratchNotes } : {}),
    ...(uncountedNotes !== undefined ? { uncounted: uncountedNotes } : {}),
  };
}

/**
 * Resolves the ruleset a recorded play should be re-simulated under. Thin wrapper over {@link resolveRuleset}
 * that supplies the replay's own gauge pick and debug judge-window override. A replay recorded before long notes kept
 * their kind is read as `rulesetId` played it ({@link withJudgedLongNotes}). A stage cut out of a NONSTOP play runs on
 * that play's gauge, whose values come from the whole play's notes (`play.course.gaugeNotes`).
 */
export function resolveRulesetConfig(
  replay: BeMusicReplay,
  rulesetId: RulesetId,
  options: ResolveRulesetOptions = {},
): RulesetConfig {
  const { course } = replay.play;
  const playOptions: ResolveRulesetOptions = {
    selectedGauge: replay.play.gauge,
    // Gauge auto-shift is carried (ADR 0019): it shifts along the target ruleset's own ladder.
    ...(replay.play.bottomShiftableGauge !== undefined
      ? { bottomShiftableGauge: replay.play.bottomShiftableGauge }
      : {}),
    ...(replay.play.gaugeAutoShift !== undefined ? { gaugeAutoShift: replay.play.gaugeAutoShift } : {}),
    ...(rulesetId === 'beatoraja' && replay.play.judgeAlgorithm !== undefined
      ? { judgeAlgorithm: replay.play.judgeAlgorithm }
      : {}),
    // GAMBOL is LR2's own; another ruleset re-judges the inputs with its own windows.
    ...(rulesetId === 'lr2' && replay.play.lr2Gambol !== undefined ? { lr2Gambol: replay.play.lr2Gambol } : {}),
    ...(rulesetId === 'beatoraja' && replay.play.customJudge !== undefined
      ? { customJudge: replay.play.customJudge }
      : {}),
    ...(replay.play.judgeWindowOverrideMs !== undefined
      ? { judgeWindowOverrideMs: replay.play.judgeWindowOverrideMs }
      : {}),
    ...(course === undefined ? {} : { course: courseStageRulesetOptions(course) }),
    ...resolveChartJudgeOption(replay.chart.chartPlayOptions),
    ...options,
    // A legacy replay always uses compatibility, regardless of the viewer's current choice.
    bmsonTotalMode: replay.play.bmsonTotalMode ?? 'beatoraja',
  };
  const resolveWith = (notes: ReplayGaugeNotes): RulesetConfig =>
    resolveRuleset(createChartFacts(replay, notes.all), rulesetId, {
      ...(notes.autoScratch !== undefined ? { autoScratchNotes: notes.autoScratch } : {}),
      ...(notes.uncounted !== undefined ? { uncountedNotes: notes.uncounted } : {}),
      ...playOptions,
    });
  const config = resolveWith(countReplayGaugeNotes(withJudgedLongNotes(replay, rulesetId)));
  // Only a NONSTOP stage shares its gauge with other notes than its own.
  if (course?.kind !== 'nonstop' || course.gaugeNotes === undefined) return config;
  const { gauge, gaugeFallback, gaugeBank, effectiveTotal } = resolveWith(
    hasNativeLongNotes(replay) ? course.gaugeNotes : legacyGaugeNotes(course.gaugeNotes, rulesetId),
  );
  return {
    ...config,
    gauge,
    effectiveTotal,
    ...(gaugeFallback !== undefined ? { gaugeFallback } : {}),
    ...(gaugeBank !== undefined ? { gaugeBank } : {}),
  };
}

/** `notes` with the long-note modes `ruleset` played them in before long notes kept their kind. */
function legacyGaugeNotes(notes: ReplayGaugeNotes, ruleset: RulesetId): ReplayGaugeNotes {
  const played = (counts: RulesetNoteCounts): RulesetNoteCounts =>
    mapLongNoteCounts(counts, (mode) => legacyLongNoteMode(ruleset, mode));
  return {
    all: played(notes.all),
    ...(notes.autoScratch !== undefined ? { autoScratch: played(notes.autoScratch) } : {}),
    ...(notes.uncounted !== undefined ? { uncounted: played(notes.uncounted) } : {}),
  };
}

/** The ruleset course options a recorded course stage was played under. */
export function courseStageRulesetOptions(course: ReplayCourseStage): RulesetCourseOptions {
  const options: RulesetCourseOptions = { kind: course.kind };
  if (course.gaugeSet !== undefined) options.gaugeSet = course.gaugeSet;
  if (course.judge !== undefined) options.judge = course.judge;
  if (course.carryIn !== undefined) options.initialGauge = course.carryIn.gauge;
  if (course.carryIn?.gauges !== undefined) options.initialGauges = course.carryIn.gauges;
  return options;
}

/** The course-wide combo and max combo a recorded course stage starts from (0 / 0 for the first stage). */
export function courseStageCarryCombo(course: ReplayCourseStage): { combo: number; maxCombo: number } {
  const combo = course.carryIn?.combo ?? 0;
  return { combo, maxCombo: Math.max(course.carryIn?.maxCombo ?? 0, combo) };
}
