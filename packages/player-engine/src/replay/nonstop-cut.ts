import { shiftChartOptionProgram } from './chart-options.ts';
import type { ReplayConditionalBlock } from './conditional-blocks.ts';
import type { ReplayEnd } from './end.ts';
import { applyFieldRules, applyFieldRulesToAll, type FieldRules } from './field-rules.ts';
import type {
  BeMusicReplay,
  ReplayChart,
  ReplayControlInputEvent,
  ReplayCourseStage,
  ReplayInputEvent,
  ReplayJudgeRank,
  ReplayNote,
  ReplayPlay,
} from './format.ts';
import type { NonstopStageChartFacts, ReplayNonstopStage } from './nonstop.ts';
import { resolveReplayOptionsAt } from './options.ts';
import { resolveReplayTempoAt, resolveReplayViewAt } from './view.ts';

/** One stage to cut out of a stitched play ({@link cutNonstopStage}). */
export interface NonstopStageCut {
  index: number;
  stage: ReplayNonstopStage;
  /** What the stage's own chart is. */
  facts: NonstopStageChartFacts;
  /** The stage's notes and inputs, on the clock of the stitched play. */
  notes: readonly ReplayNote[];
  inputs: readonly ReplayInputEvent[];
  /** The stage's place in the course. */
  course: ReplayCourseStage;
  /** When the play was given up, if it was before the stage ended. */
  quitUs?: number;
}

interface CutContext extends NonstopStageCut {
  play: ReplayPlay;
}

/** A time of the stitched play in the stage's own clock. */
function toStageClock<Time extends number | undefined>(timeUs: Time, { stage }: NonstopStageCut): Time {
  return (timeUs === undefined ? undefined : timeUs - stage.offsetUs) as Time;
}

/** Entries that hold one time, `timeUs`, in the stage's own clock. */
function allToStageClock<Entry extends { timeUs: number }>(entries: readonly Entry[], cut: NonstopStageCut): Entry[] {
  return entries.map((entry) => ({ ...entry, timeUs: toStageClock(entry.timeUs, cut) }));
}

/** When the stage's window opens. The first stage has the play from its start, before the chart's second 0 included. */
function windowStartOf({ index, stage }: NonstopStageCut): number {
  return index === 0 ? Number.NEGATIVE_INFINITY : stage.windowStartUs;
}

function isInWindow(timeUs: number, cut: NonstopStageCut): boolean {
  return timeUs >= windowStartOf(cut) && timeUs < (cut.stage.windowEndUs ?? Number.POSITIVE_INFINITY);
}

/** The changes made in the stage's window. One at its very start is part of the state the stage starts from. */
function changesInWindow<Change extends { timeUs: number }>(
  changes: readonly Change[] | undefined,
  cut: NonstopStageCut,
): Change[] | undefined {
  const own = (changes ?? []).filter(
    (change) => isInWindow(change.timeUs, cut) && change.timeUs !== windowStartOf(cut),
  );
  return own.length > 0 ? allToStageClock(own, cut) : undefined;
}

/** The START / SELECT presses of the stage's window, each with its release, which can come after the window. */
function cutControlInputs(
  inputs: readonly ReplayControlInputEvent[] | undefined,
  cut: NonstopStageCut,
): ReplayControlInputEvent[] | undefined {
  const held = new Map<string, boolean>();
  const own = (inputs ?? []).filter((input) => {
    const key = `${input.button}:${input.code ?? ''}`;
    const pressedHere = input.action === 'up' ? held.get(key) : undefined;
    const here = pressedHere ?? isInWindow(input.timeUs, cut);
    if (input.action === 'down') held.set(key, here);
    else held.delete(key);
    return here;
  });
  return own.length > 0 ? allToStageClock(own, cut).map((input, seq) => ({ ...input, seq })) : undefined;
}

const NOTE_RULES: FieldRules<ReplayNote, NonstopStageCut> = {
  // Numbered again within the stage.
  id: 'given',
  channel: 'keep',
  sourceChannel: 'keep',
  generatedLongNote: 'keep',
  type: 'keep',
  timeUs: 'shift',
  endTimeUs: 'shift',
  playedEndTimeUs: 'shift',
  lnMode: 'keep',
  sourceLNMode: 'keep',
  damage: 'keep',
  recovery: 'keep',
  silent: 'keep',
  uncounted: 'keep',
  zone: 'keep',
  zoneInner: 'keep',
  conditional: 'keep',
  movedAtUs: 'shift',
};

const INPUT_RULES: FieldRules<ReplayInputEvent, NonstopStageCut> = {
  // Numbered again within the stage.
  seq: 'given',
  timeUs: 'shift',
  action: 'keep',
  channels: 'keep',
  source: 'keep',
  code: 'keep',
  spin: 'keep',
  inferred: 'keep',
  undecided: (undecided, cut) =>
    undecided?.noteTimeUs === undefined
      ? undecided
      : { ...undecided, noteTimeUs: toStageClock(undecided.noteTimeUs, cut) },
};

function cutInputs(cut: NonstopStageCut): ReplayInputEvent[] {
  const copies = cut.inputs.map((input, seq) => ({ ...input, seq }));
  return applyFieldRulesToAll(copies, INPUT_RULES, cut.stage.offsetUs, cut);
}

const CONDITIONAL_BLOCK_RULES: FieldRules<ReplayConditionalBlock, NonstopStageCut> = {
  timeUs: 'shift',
  defaultBranch: 'keep',
  branch: 'keep',
  secondPlayer: (player, cut) =>
    player?.timeUs === undefined ? player : { ...player, timeUs: toStageClock(player.timeUs, cut) },
};

const JUDGE_RANK_RULES: FieldRules<ReplayJudgeRank, NonstopStageCut> = {
  percent: 'keep',
  sourceRank: 'keep',
  sourceExRank: 'keep',
  timeline: (timeline, cut) => timeline && allToStageClock(timeline, cut),
  stageRanks: (ranks, cut) => ranks && allToStageClock(ranks, cut),
};

function cutNotes(notes: readonly ReplayNote[], cut: NonstopStageCut): ReplayNote[] {
  const copies = notes.map((note, id) => ({ ...note, id }));
  return applyFieldRulesToAll(copies, NOTE_RULES, cut.stage.offsetUs, cut);
}

const CHART_RULES: FieldRules<ReplayChart, NonstopStageCut> = {
  // The stage's own chart, which the stitched one is not.
  title: (_title, { facts }) => facts.title,
  subtitle: (_subtitle, { facts }) => facts.subtitle,
  artist: (_artist, { facts }) => facts.artist,
  genre: (_genre, { facts }) => facts.genre,
  playLevel: (_playLevel, { facts }) => facts.playLevel,
  difficulty: (_difficulty, { facts }) => facts.difficulty,
  sha256: (_sha256, { facts }) => facts.sha256,
  md5: (_md5, { facts }) => facts.md5,
  chartFingerprint: (_fingerprint, { facts }) => facts.chartFingerprint,
  bmd: (_bmd, { facts }) => facts.bmd,
  // These tell of the whole stitched chart, and a run does not hold the stage's.
  playFingerprint: 'drop',
  headerBPM: 'drop',
  bpmRange: 'drop',
  sourceFormat: 'keep',
  totalUnit: 'keep',
  laneMode: 'keep',
  total: 'keep',
  lnMode: 'keep',
  chartOptions: (program, { stage }) => program && shiftChartOptionProgram(program, stage),
  chartPlayOptions: 'keep',
  judgeRank: (rank, cut) => applyFieldRules({ ...rank }, JUDGE_RANK_RULES, cut.stage.offsetUs, cut),
  // Every stage gets the reversal, one that ended before it too: a press after it is judged on the mirrored clock, which
  // can take it back over the start of the stage that reversed.
  reversalTimeUs: 'shift',
  reversalActivationUs: 'shift',
  conditionalBlocks: (blocks, cut) =>
    blocks?.map((block) => applyFieldRules({ ...block }, CONDITIONAL_BLOCK_RULES, cut.stage.offsetUs, cut)),
  conditionalLamp: 'keep',
  noteCount: (_count, { notes }) => notes.filter((note) => note.type === 'normal' || note.type === 'long').length,
  notes: (_notes, cut) => cutNotes(cut.notes, cut),
  // A run names no stage for these. Only a play with `#CONDITIONAL` blocks has them.
  arrangedNotes: (notes, cut) =>
    notes &&
    cutNotes(
      notes.filter((note) => isInWindow(note.timeUs, cut)),
      cut,
    ),
};

/** The end of the whole play for the stage it was given up in; the stages before it were played to their end. */
function cutEnd(end: ReplayEnd, cut: CutContext): ReplayEnd {
  if (!('timeUs' in end)) return { ...end };
  return cut.quitUs === undefined
    ? { reason: 'complete' }
    : { reason: end.reason, timeUs: toStageClock(cut.quitUs, cut) };
}

const PLAY_RULES: FieldRules<ReplayPlay, CutContext> = {
  inputSources: 'keep',
  analogScratch: 'keep',
  bmsonTotalMode: 'keep',
  // The state the stage started from, and the changes made in its window.
  options: (options, cut) => {
    const state = resolveReplayOptionsAt(options, cut.play.optionChanges, windowStartOf(cut));
    return options === undefined && Object.keys(state).length === 0 ? undefined : state;
  },
  optionChanges: changesInWindow,
  view: (view, cut) => {
    const state = resolveReplayViewAt(view, cut.play.viewChanges, windowStartOf(cut));
    return view === undefined && Object.keys(state).length === 0 ? undefined : state;
  },
  viewChanges: changesInWindow,
  tempo: (tempo, cut) => {
    const state = resolveReplayTempoAt(tempo, cut.play.tempoChanges, windowStartOf(cut));
    return state === 1 ? undefined : state;
  },
  tempoChanges: changesInWindow,
  controlInputs: cutControlInputs,
  mode: 'keep',
  longNoteSemantics: 'keep',
  beatorajaRules: 'keep',
  autoScratch: 'keep',
  judgeAlgorithm: 'keep',
  lr2Gambol: 'keep',
  customJudge: 'keep',
  longNoteModifier: 'keep',
  longNoteRate: 'keep',
  sevenToNinePattern: 'keep',
  sevenToNineType: 'keep',
  sevenToNineThresholdBPM: 'keep',
  sevenToNineApplied: 'keep',
  battleMode: 'keep',
  battleSourceVariant: 'keep',
  battleTempo: 'keep',
  battleAssist1P: 'keep',
  battleAssist2P: 'keep',
  dBattleScratch: 'keep',
  lr2ExtraMode: 'keep',
  lr2ExtraLevel: 'keep',
  lr2ExtraEffectiveLevel: 'keep',
  lr2ExtraTempo: 'keep',
  extraNoteDepth: 'keep',
  extraNoteScratch: 'keep',
  longNoteOverride: 'keep',
  mineModifier: 'keep',
  // What the modifiers changed in the whole play: a run does not hold it stage by stage.
  battleChangedObjectCount: 'keep',
  battleDroppedObjectCount: 'keep',
  lr2Mania: 'keep',
  lr2ExtraConvertedObjectCount: 'keep',
  extraNoteChangeCount: 'keep',
  longNoteModifierChangeCount: 'keep',
  longNoteOverrideChangeCount: 'keep',
  mineModifierChangeCount: 'keep',
  scrollModifier: 'keep',
  scrollSection: 'keep',
  scrollRate: 'keep',
  // In beats of the stitched chart, of which a run holds no stage's first. A replay whose modifier has no timeline is
  // refused, so it stays.
  scrollModifierTimeline: 'keep',
  scrollModifierChanged: 'keep',
  autoScratch1P: 'keep',
  autoScratch2P: 'keep',
  anyKey: 'keep',
  gauge: 'keep',
  gauge2P: 'keep',
  randomLane: 'keep',
  playerChartPlayOptions: 'keep',
  dpFlip: 'keep',
  judgeWindowOverrideMs: 'keep',
  judgeRuleset: 'keep',
  // The stitched chart has no control flow left. The stage's chart was resolved before, with these draws.
  randomDraws: (_draws, { stage }) => stage.randomDraws?.map((draw) => ({ ...draw })),
  end: cutEnd,
  endOnFailure: 'keep',
  gaugeAutoShift: 'keep',
  bottomShiftableGauge: 'keep',
  course: (_course, { course }) => course,
  // Only the first stage's own chart started the play: the later stages begin inside it.
  openingMeasureUs: (openingMeasureUs, { index }) => (index === 0 ? openingMeasureUs : undefined),
  native: 'keep',
};

const REPLAY_RULES: FieldRules<BeMusicReplay, NonstopStageCut> = {
  format: 'keep',
  version: 'keep',
  createdAt: 'keep',
  recorder: 'keep',
  clock: 'keep',
  chart: (chart, cut) => applyFieldRules({ ...chart }, CHART_RULES, cut.stage.offsetUs, cut),
  inputs: (_inputs, cut) => cutInputs(cut),
  play: (play, cut) => applyFieldRules({ ...play }, PLAY_RULES, cut.stage.offsetUs, { ...cut, play }),
  // The results of the whole play.
  results: 'drop',
};

/**
 * One stage of a stitched NONSTOP play as a replay of its own, on its own clock. The tables above say what it holds of
 * each field of the play, and what of the stage's chart it holds instead.
 */
export function cutNonstopStage(replay: BeMusicReplay, cut: NonstopStageCut): BeMusicReplay {
  return applyFieldRules({ ...replay }, REPLAY_RULES, cut.stage.offsetUs, cut);
}
