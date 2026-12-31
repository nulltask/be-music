import { PLAY_MODE_LAYOUTS, resolveLaneSide } from '@be-music/chart-model';
import type { LR2ManiaChartRates } from '../core/lr2-mania-chart.ts';
import type { CourseLaneOption } from '../course/stage-rules.ts';
import { listReplayNotesPlayed } from '../replay/conditional-blocks.ts';
import type { BeMusicReplay, ReplayNote, ReplayPlay } from '../replay/format.ts';
import type { ReplayLongNoteModifier, ReplayMineModifier, ReplayScrollModifier } from '../replay/modifiers.ts';
import type { ReplayViewState } from '../replay/view.ts';
import { isCustomJudgeAssist } from '../ruleset/custom-judge.ts';
import { compareClearLamps, type ClearLamp } from '../ruleset/clear-lamp.ts';
import type { RulesetId } from '../ruleset/definitions.ts';
import { splitOptionSource, type QualifiedOptionValue } from '../ruleset/option-source.ts';

/**
 * How assisted a play is, mildest first (#602). A play takes the highest class of its options.
 *
 * - `none`: no assist.
 * - `light`: beatoraja's LIGHT_ASSIST options, LR2's EASY-capped options and separate-lamp modes, and
 *   That-Which-Must-Not-Be-Named's assist options.
 * - `assist`: beatoraja's ASSIST options (and the debug judge-window override, which widens the windows as CUSTOM JUDGE
 *   does).
 * - `no-save`: an option whose source saves no data from the play (That-Which-Must-Not-Be-Named's BATTLE and the PC
 *   edition's ANY KEY, beatoraja PRACTICE).
 */
export const ASSIST_CLASSES = ['none', 'light', 'assist', 'no-save'] as const;

export type AssistClass = (typeof ASSIST_CLASSES)[number];

/** LR2's separate lamps, kept apart from a chart's ordinary record: D-BATTLE, SP TO DP and EXTRA MODE. */
export type LR2RecordSlot = 'd-battle' | 'sp-to-dp' | 'extra';

/** The record a play keeps under a ruleset: a chart's ordinary record, or one of LR2's separate lamps. */
export type RecordSlot = 'main' | LR2RecordSlot;

/**
 * Where an option comes from: a judge ruleset's source game, or Be-Music itself (its debug judge-window override, and its
 * record rule for a player's nanasigroove NOTES COPY).
 */
export type AssistSource = RulesetId | 'be-music';

/** One assisted option a play used, with the source that classifies it. */
export interface AssistFinding {
  /**
   * What the option is: `auto-scratch`, `any-key`, `judge-window-override`, `custom-judge`, `bpm-guide`, `hs-fix-constant`,
   * `practice` (of a play about to start: it records no replay), `extra-notes`, `lr2-extra-mode`, `seven-to-nine`, `mine-remove`, `scroll-remove`, `long-note:<modifier>`,
   * `nanasi-notes:<COPY|DBLCOPY>` or a lane or battle option's value (`H-RANDOM`, `SCATTER`, `BATTLE`, `D-BATTLE`, …).
   */
  option: string;
  source: AssistSource;
  assistClass: Exclude<AssistClass, 'none'>;
  /** Set for LR2's separate-lamp modes. */
  lr2Slot?: LR2RecordSlot;
}

/**
 * What the classification reads of a play's options. Of an option that changes the chart it reads which it is and whether
 * it changed anything, so a play about to start can be classified too (`planned-assists.ts`).
 */
export interface AssistPlay extends Pick<
  ReplayPlay,
  | 'anyKey'
  | 'judgeWindowOverrideMs'
  | 'customJudge'
  | 'view'
  | 'viewChanges'
  | 'playerChartPlayOptions'
  | 'longNoteOverride'
> {
  rules: Pick<ReplayPlay['rules'], 'ruleset'>;
  autoScratch: Readonly<ReplayPlay['autoScratch']>;
  randomLane?: Readonly<NonNullable<ReplayPlay['randomLane']>>;
  battle?: Pick<NonNullable<ReplayPlay['battle']>, 'mode'>;
  lr2Mania?: Pick<NonNullable<ReplayPlay['lr2Mania']>, keyof LR2ManiaChartRates>;
  /** Only whether it was on. */
  lr2Extra?: object;
  extraNotes?: Pick<NonNullable<ReplayPlay['extraNotes']>, 'changed'>;
  sevenToNine?: Pick<NonNullable<ReplayPlay['sevenToNine']>, 'applied'>;
  mines?: ReplayMineModifier;
  scroll?:
    | Extract<ReplayScrollModifier, { modifier: 'REMOVE' }>
    | { modifier: Exclude<ReplayScrollModifier['modifier'], 'REMOVE'> };
  longNotes?: Pick<ReplayLongNoteModifier, 'modifier'>;
}

type AssistNote = Pick<
  ReplayNote,
  'channel' | 'timeUs' | 'conditional' | 'generatedLongNote' | 'tailRemoved' | 'lnMode' | 'sourceLNMode'
>;

/** What the classification reads of a play's chart. */
export type AssistChart = Pick<BeMusicReplay['chart'], 'bpmRange' | 'conditionalBlocks'> &
  Partial<Pick<BeMusicReplay['chart'], 'laneMode' | 'chartPlayOptions'>> & {
    notes: readonly AssistNote[];
  };

/** The facts of a play the classification reads: its recorded options and chart. */
export interface AssistReplay {
  play: AssistPlay;
  chart: AssistChart;
}

/**
 * A play as the rules read it. Its chart has no `notes`: those hold every `#CONDITIONAL` branch, and what an option did
 * to a branch the play did not take is no assist of the play.
 */
interface PlayedAssistReplay {
  readonly play: AssistPlay;
  readonly chart: Omit<AssistChart, 'notes' | 'conditionalBlocks'> & { readonly playedNotes: readonly AssistNote[] };
}

/** A lane option without the source it may carry. */
type LaneOptionName = Exclude<CourseLaneOption, QualifiedOptionValue>;

/**
 * The source that makes a lane option a light assist, if any does. A lane option does not compile until it has an entry.
 *
 * - `beatoraja`: those that declare LIGHT_ASSIST (0.8.9 `Random`, `LaneShuffleModifier`, `NoteShuffleModifier`).
 * - `lr2`: those that cap the lamp at EASY and save no score (OpenLR2 `LR2f.cpp` L9334, `random > 3`).
 * - `either`: LR2's CONVERGE (`random` 5) and beatoraja's PMS CONVERGE (`ConvergeRandomizer`, LIGHT_ASSIST) both do.
 * - `none`: no source does. `RANDOM+` is nanasigroove's, which has no assist class.
 */
const LANE_OPTION_ASSISTS: Readonly<Record<LaneOptionName, 'beatoraja' | 'lr2' | 'either' | 'none'>> = {
  OFF: 'none',
  MIRROR: 'none',
  RANDOM: 'none',
  'R-RANDOM': 'none',
  'S-RANDOM': 'none',
  'S-RANDOM-CORRECTED': 'none',
  'RANDOM+': 'none',
  'SYNCHRONIZE-RANDOM': 'none',
  'SYMMETRY-RANDOM': 'none',
  SPIRAL: 'beatoraja',
  'H-RANDOM': 'beatoraja',
  'ALL-SCR': 'beatoraja',
  'RANDOM-EX': 'beatoraja',
  'S-RANDOM-EX': 'beatoraja',
  RANDOM_PLAYABLE: 'beatoraja',
  S_RANDOM_PLAYABLE: 'beatoraja',
  SCATTER: 'lr2',
  'SCATTER-CORRECTED': 'lr2',
  'CONVERGE-CORRECTED': 'lr2',
  CONVERGE: 'either',
};

/** Whether what the player saw was ever `matches`: at the start of the play or after a later change. */
function viewEverWas({ view, viewChanges = [] }: AssistPlay, matches: (view: ReplayViewState) => boolean): boolean {
  return (view !== undefined && matches(view)) || viewChanges.some(matches);
}

/** The play variant behind each lane mode a replay records. */
const VARIANT_BY_LANE_MODE = new Map(Object.values(PLAY_MODE_LAYOUTS).map((layout) => [layout.label, layout.variant]));

/**
 * Whether the chart has a 2P side, where the 2P AUTO SCRATCH plays a part: a note on a lane of that side. 9 KEY, a generic
 * keyboard and a foot pedal chart have none, though their lanes can be on 2P channels.
 */
function hasSecondPlayerSide({ playedNotes, laneMode }: PlayedAssistReplay['chart']): boolean {
  if (laneMode === 'FOOTPEDAL') return false;
  const variant = laneMode === undefined ? undefined : VARIANT_BY_LANE_MODE.get(laneMode);
  return playedNotes.some((note) => resolveLaneSide(note.channel, variant) === '2P');
}

/** Whether a long-note modifier generated a CN or HCN (beatoraja `LongNoteModifier` marks only those ASSIST). */
function generatedChargeNote({ chart }: PlayedAssistReplay): boolean {
  return chart.playedNotes.some(
    (note) => note.generatedLongNote === true && note.lnMode !== undefined && (note.sourceLNMode ?? note.lnMode) !== 1,
  );
}

/** Whether the long-note modifier took the tail of a long note. */
function lostTail({ chart }: PlayedAssistReplay): boolean {
  return chart.playedNotes.some((note) => note.tailRemoved === true);
}

/** Which source a bare value or a ruleset-relative switch belongs to under `ruleset` (ADR 0019). */
function sourceOf(qualified: RulesetId | undefined, playedRuleset: RulesetId): RulesetId {
  return qualified ?? playedRuleset;
}

/** The lane-option findings of one side's recorded value. */
function laneFinding(value: string | undefined, playedRuleset: RulesetId): AssistFinding | undefined {
  if (value === undefined) return undefined;
  const { source: qualified, name } = splitOptionSource(value);
  // A replay that was not read by `parseReplay` can name an option Be-Music does not have: no source assists it.
  const assistedBy = LANE_OPTION_ASSISTS[name as LaneOptionName] ?? 'none';
  if (assistedBy === 'none') return undefined;
  const source =
    assistedBy !== 'either' ? assistedBy : sourceOf(qualified, playedRuleset) === 'beatoraja' ? 'beatoraja' : 'lr2';
  return { option: name, source, assistClass: 'light' };
}

/** A battle mode without the source it may carry. */
type BattleModeName = Exclude<NonNullable<AssistPlay['battle']>['mode'], QualifiedOptionValue>;

/** What a battle mode is under its source, `source` being that of a `BATTLE`. A mode does not compile without an entry. */
const BATTLE_ASSISTS: Readonly<Record<BattleModeName, (source: RulesetId) => AssistFinding | undefined>> = {
  // beatoraja's BATTLE is LIGHT_ASSIST (`BMSPlayer` L252); That-Which-Must-Not-Be-Named's saves no score data. A
  // qualified value keeps its source; a bare one is the played ruleset's (LR2 defines no one-player BATTLE).
  BATTLE: (source) =>
    source === 'dx'
      ? { option: 'BATTLE', source: 'dx', assistClass: 'no-save' }
      : { option: 'BATTLE', source: 'beatoraja', assistClass: 'light' },
  // `KeyModeConvert.assist`: ASSIST since beatoraja 0.9.0 (`BMSPlayer` L252).
  'BATTLE-AS': () => ({ option: 'BATTLE-AS', source: 'beatoraja', assistClass: 'assist' }),
  'D-BATTLE': () => ({ option: 'D-BATTLE', source: 'lr2', assistClass: 'light', lr2Slot: 'd-battle' }),
  'SP-TO-DP': () => ({ option: 'SP-TO-DP', source: 'lr2', assistClass: 'light', lr2Slot: 'sp-to-dp' }),
  // Two-player play keeps no single player's record (`checkReplayEligibility`).
  COUPLE: () => undefined,
  'TWO-PLAYER': () => undefined,
};

/**
 * LR2's mania chart generators. ADD NOTES and LOUDNESS set LR2's `isNosave`; ADD LONGNOTES and ADD MINES only fail its
 * score-save condition (OpenLR2 `LR2f.cpp` L67-L79, L27073-L27080), like SCATTER.
 */
const LR2_MANIA_ASSISTS: Readonly<Record<keyof LR2ManiaChartRates, AssistFinding>> = {
  addNotes: { option: 'lr2-add-notes', source: 'lr2', assistClass: 'no-save' },
  loudness: { option: 'lr2-loudness', source: 'lr2', assistClass: 'no-save' },
  addLongNotes: { option: 'lr2-add-longnotes', source: 'lr2', assistClass: 'light' },
  addMines: { option: 'lr2-add-mines', source: 'lr2', assistClass: 'light' },
};

/** Finds what one recorded option of a play is an assist of. */
type AssistRule = (replay: PlayedAssistReplay) => readonly (AssistFinding | undefined)[];

/** An option of a play no source classifies as an assist, or a field that is no option of the player's. */
const NO_ASSIST: AssistRule = () => [];

/** A rule for an option whose value alone tells: the finding when `isAssist` holds. */
const when =
  (finding: AssistFinding, isAssist: (replay: PlayedAssistReplay) => boolean): AssistRule =>
  (replay) =>
    isAssist(replay) ? [finding] : [];

/**
 * The rule of every field a replay records about its play, in the order the findings are listed. A field added to the
 * replay does not compile until it has one here: an assist it brings cannot be recorded and then pass as an unassisted
 * play.
 */
const PLAY_ASSIST_RULES: Readonly<Record<keyof ReplayPlay, AssistRule>> = {
  // AUTO SCRATCH: LR2 caps the lamp at EASY (`p1_assist` / `p2_assist`), That-Which-Must-Not-Be-Named lists it as an assist option;
  // beatoraja has no standalone switch, so LR2's rule stands in.
  autoScratch: ({ play, chart }) =>
    play.autoScratch.p1 || (play.autoScratch.p2 && hasSecondPlayerSide(chart))
      ? [{ option: 'auto-scratch', source: play.rules.ruleset === 'dx' ? 'dx' : 'lr2', assistClass: 'light' }]
      : [],
  // ANY KEY is the PC edition's assist, and the PC edition saves no play data from it (NO PLAY).
  anyKey: when({ option: 'any-key', source: 'dx', assistClass: 'no-save' }, ({ play }) => play.anyKey === true),
  judgeWindowOverrideMs: when(
    { option: 'judge-window-override', source: 'be-music', assistClass: 'assist' },
    ({ play }) => play.judgeWindowOverrideMs !== undefined,
  ),
  customJudge: when(
    { option: 'custom-judge', source: 'beatoraja', assistClass: 'assist' },
    ({ play }) => play.customJudge !== undefined && isCustomJudgeAssist(play.customJudge),
  ),
  view: ({ play, chart }) => [
    // beatoraja assists BPM GUIDE only on a chart whose BPM changes.
    viewEverWas(play, (view) => view.bpmGuide === true) &&
    chart.bpmRange !== undefined &&
    chart.bpmRange.min < chart.bpmRange.max
      ? { option: 'bpm-guide', source: 'beatoraja', assistClass: 'light' }
      : undefined,
    viewEverWas(play, (view) => view.hsFix === 'CONSTANT')
      ? { option: 'hs-fix-constant', source: 'lr2', assistClass: 'light' }
      : undefined,
  ],
  // Read with `view`.
  viewChanges: NO_ASSIST,
  // A player's nanasigroove NOTES COPY / DBLCOPY plays a single-play chart as a double-play one. A chart's record is of
  // its own key mode, so the play keeps none: Be-Music's rule (#1243), since nanasigroove records every option's play.
  // `playerChartPlayOptions` holds only what took effect, so a course stage, which leaves COPY out, is not caught. A
  // chart that forces COPY is not the player's choice; its record is of the double-play chart.
  playerChartPlayOptions: ({ play: { playerChartPlayOptions } }) => {
    const notes = playerChartPlayOptions?.notes;
    return notes === 'COPY' || notes === 'DBLCOPY'
      ? [{ option: `nanasi-notes:${notes}`, source: 'be-music', assistClass: 'no-save' }]
      : [];
  },
  randomLane: ({ play: { randomLane, rules }, chart }) => {
    // A lane arrangement the chart forced (#844) is nanasigroove's, which has no assist class, and every play of the chart
    // gets it: it is not the player's assist, whatever lane value the host recorded for it. A chart RANDOM+ is recorded as
    // nanasigroove's own `RANDOM+` since #1244, which no rule here classifies.
    // The 2P lane option arranges nothing on a chart without a 2P side, and beatoraja builds its 2P modifier only for a
    // two-player mode (`BMSPlayer` L292), so it counts there only. LR2 caps the lamp for a 2P SCATTER or CONVERGE on any
    // chart (`random > 3`, OpenLR2 `LR2f.cpp` L9334), so LR2's own 2P values always count (#1080).
    if (chart?.chartPlayOptions?.options.random !== undefined) return [];
    const secondSide = laneFinding(randomLane?.p2, rules.ruleset);
    // Without the chart's notes the side is unknown, so the option counts.
    const counts = secondSide?.source === 'lr2' || chart?.playedNotes === undefined || hasSecondPlayerSide(chart);
    return [laneFinding(randomLane?.p1, rules.ruleset), counts ? secondSide : undefined];
  },
  battle: ({ play: { battle, rules } }) => {
    if (battle === undefined) return [];
    const { source, name } = splitOptionSource(battle.mode);
    return [BATTLE_ASSISTS[name as BattleModeName]?.(sourceOf(source, rules.ruleset))];
  },
  lr2Mania: ({ play: { lr2Mania } }) =>
    lr2Mania === undefined
      ? []
      : Object.entries(LR2_MANIA_ASSISTS).map(([generator, finding]) =>
          lr2Mania[generator as keyof LR2ManiaChartRates] > 0 ? finding : undefined,
        ),
  lr2Extra: when(
    { option: 'lr2-extra-mode', source: 'lr2', assistClass: 'light', lr2Slot: 'extra' },
    ({ play }) => play.lr2Extra !== undefined,
  ),
  extraNotes: when(
    { option: 'extra-notes', source: 'beatoraja', assistClass: 'assist' },
    ({ play }) => play.extraNotes?.changed === true,
  ),
  sevenToNine: when(
    { option: 'seven-to-nine', source: 'beatoraja', assistClass: 'light' },
    ({ play }) => play.sevenToNine?.applied === true,
  ),
  mines: when(
    { option: 'mine-remove', source: 'beatoraja', assistClass: 'light' },
    ({ play: { mines } }) => mines?.modifier === 'REMOVE' && mines.removed > 0,
  ),
  scroll: when(
    { option: 'scroll-remove', source: 'beatoraja', assistClass: 'light' },
    ({ play: { scroll } }) => scroll?.modifier === 'REMOVE' && scroll.changed,
  ),
  longNotes: (replay) => {
    const modifier = replay.play.longNotes?.modifier;
    switch (modifier) {
      // LEGACY NOTE assists only a chart it converted: a chart without charge notes keeps its standard lamp (RemyWiki's
      // IIDX Glossary; the official page names no lamp).
      case 'LEGACY':
        return lostTail(replay) ? [{ option: 'long-note:LEGACY', source: 'dx', assistClass: 'light' }] : [];
      case 'REMOVE':
        return lostTail(replay) ? [{ option: 'long-note:REMOVE', source: 'beatoraja', assistClass: 'assist' }] : [];
      case 'ADD_CN':
      case 'ADD_HCN':
      case 'ADD_ALL':
        return generatedChargeNote(replay)
          ? [{ option: `long-note:${modifier}`, source: 'beatoraja', assistClass: 'assist' }]
          : [];
      // beatoraja marks only a generated CN or HCN.
      case 'ADD_LN':
      case undefined:
        return [];
      default:
        modifier satisfies never;
        return [];
    }
  },
  // A play whose notes the Long Note Override changed yields other judgments than the chart's, so its figures compare
  // with no play of the chart: it keeps no record. Be-Music's rule, as no reference has the option; a chart whose long
  // notes are of the forced kind already keeps its record.
  longNoteOverride: ({ play: { longNoteOverride }, chart }) =>
    longNoteOverride !== undefined && chart.playedNotes.some((note) => note.sourceLNMode !== undefined)
      ? [{ option: `long-note-override:${longNoteOverride}`, source: 'be-music', assistClass: 'no-save' }]
      : [],

  // The player's other choices, which no source classifies as an assist.
  gauge: NO_ASSIST,
  gaugeAutoShift: NO_ASSIST,
  bottomShiftableGauge: NO_ASSIST,
  endOnFailure: NO_ASSIST,
  dpFlip: NO_ASSIST,
  judgeAlgorithm: NO_ASSIST,
  // LR2 saves a GAMBOL play as a normal one: it is not in its score-save condition.
  lr2Gambol: NO_ASSIST,
  // What they change in the judging, the chart and the view has fields of its own.
  options: NO_ASSIST,
  optionChanges: NO_ASSIST,
  // Facts of the play that a ranking reads itself (`checkReplayEligibility`): who played, how fast, of what course, and
  // by which reading of a zero TOTAL.
  mode: NO_ASSIST,
  tempo: NO_ASSIST,
  tempoChanges: NO_ASSIST,
  course: NO_ASSIST,
  bmsonTotalMode: NO_ASSIST,
  // How the play went, and on what.
  rules: NO_ASSIST,
  inputSources: NO_ASSIST,
  analogScratch: NO_ASSIST,
  controlInputs: NO_ASSIST,
  randomDraws: NO_ASSIST,
  openingMeasureUs: NO_ASSIST,
  end: NO_ASSIST,
};

/**
 * The assisted options a play used, each classified by the rules of the source it comes from (#602): LR2 beta3 100201
 * (OpenLR2 `LR2f.cpp` L9196-L9364, L27075-L27095), beatoraja 0.8.9 (`BMSPlayer` L201-L364 and the pattern modifiers),
 * and That-Which-Must-Not-Be-Named AC 34 (its option page: assist options, and BATTLE saves no score). A bare value that two sources
 * define (BATTLE, CONVERGE, AUTO SCRATCH) is the played ruleset's own, as ADR 0019 reads it. Only recorded facts are read,
 * so the server's re-simulation classifies a play the same way: beatoraja's chart-dependent cases use what the notes show
 * of them, or the recorded fact where they cannot (mines removed, scroll changed, the chart's BPM range). What an option
 * did to the notes of a `#CONDITIONAL` branch the play did not take is no assist, as the play had none of them.
 */
export function classifyReplayAssists(replay: AssistReplay): AssistFinding[] {
  const findings: AssistFinding[] = [];
  const played = readPlayedNotes(replay);
  for (const rule of Object.values(PLAY_ASSIST_RULES)) {
    for (const finding of rule(played)) {
      if (finding !== undefined && !findings.some((known) => known.option === finding.option))
        findings.push({ ...finding });
    }
  }
  return findings;
}

function readPlayedNotes({ play, chart }: AssistReplay): PlayedAssistReplay {
  // A caller that asks about a play alone may have no chart: the rules then take the options as they are.
  if (!chart) return { play, chart };
  const { bpmRange, laneMode, chartPlayOptions } = chart;
  return { play, chart: { bpmRange, laneMode, chartPlayOptions, playedNotes: listReplayNotesPlayed(chart) } };
}

/** The highest class among `findings` ({@link ASSIST_CLASSES}); `none` for none. */
export function resolveAssistClass(findings: readonly { assistClass: AssistClass }[]): AssistClass {
  let index = 0;
  for (const finding of findings) index = Math.max(index, ASSIST_CLASSES.indexOf(finding.assistClass));
  return ASSIST_CLASSES[index]!;
}

/**
 * How a cleared play's lamp is limited: `cap` keeps any lamp up to `lamp` (LR2's EASY), `replace` awards `lamp` for
 * any clear (beatoraja's LIGHT ASSIST EASY / ASSIST EASY, That-Which-Must-Not-Be-Named's ASSIST CLEAR). A failed play stays FAILED.
 */
export interface RecordLampRule {
  rule: 'cap' | 'replace';
  lamp: ClearLamp;
}

/** What a play's assist class means for its records under one judge ruleset: one output per decision, not one boolean. */
export interface RecordPolicy {
  ruleset: RulesetId;
  assistClass: AssistClass;
  /** Whether the play keeps anything in its local record (`no-save` keeps nothing). */
  keepsRecord: boolean;
  /** Whether its EX score, BP and max combo may improve the record; otherwise only its lamp and play count count. */
  updatesScore: boolean;
  /** How its lamp is limited; absent when it is not. */
  lamp?: RecordLampRule;
  /** Which record the play keeps: the chart's ordinary one, or an LR2 separate lamp. */
  recordSlot: RecordSlot;
  /** Whether a course run with a stage of this class keeps a course record, and the stage its chart's (LR2 and beatoraja: no). */
  keepsCourseRecord: boolean;
  /** Where the Scoreboard puts the play: the main board, the assisted board, or stored without ranking. */
  scoreboard: 'main' | 'assisted' | 'unranked';
  /** The replay is always kept: it is what the records are derived from. */
  keepsReplay: true;
}

/**
 * The consequences of a play's assisted options under `ruleset`, each ruleset by its own rules (#602):
 *
 * - `lr2` (OpenLR2 L9196-L9364): an assisted play caps its lamp at EASY and keeps only its lamp and play count. D-BATTLE,
 *   SP TO DP and EXTRA MODE keep a separate lamp instead, capped at EASY only with another assist (AUTO SCRATCH on
 *   D-BATTLE excepted, as LR2's `isForceEasy` exempts it).
 * - `beatoraja` (`BMSPlayer.createScoreData`, `PlayDataAccessor.updateScore`): a cleared LIGHT_ASSIST play is LIGHT ASSIST
 *   EASY and an ASSIST one ASSIST EASY; `updateScore` is off, so only the lamp and play count update.
 * - `dx`: an assisted clear is ASSIST CLEAR (the ASSIST EASY lamp) and saves no score, as the original pages leave the
 *   score open and both LR2 and beatoraja block it. `plugout` follows it.
 *
 * `no-save` keeps nothing under any ruleset. A course run with any assisted stage keeps no course record (LR2's
 * `CheckScoreSaveConditon`, beatoraja's `updateCourseScore`). The Scoreboard ranks `none` on the main board, `light` and
 * `assist` on the assisted board, and stores `no-save` unranked.
 */
export function resolveRecordPolicy(findings: readonly AssistFinding[], ruleset: RulesetId): RecordPolicy {
  const assistClass = resolveAssistClass(findings);
  const base = { ruleset, assistClass, keepsReplay: true as const };
  if (assistClass === 'none')
    return {
      ...base,
      keepsRecord: true,
      updatesScore: true,
      recordSlot: 'main',
      keepsCourseRecord: true,
      scoreboard: 'main',
    };
  if (assistClass === 'no-save')
    return {
      ...base,
      keepsRecord: false,
      updatesScore: false,
      recordSlot: 'main',
      keepsCourseRecord: false,
      scoreboard: 'unranked',
    };
  const assisted = {
    ...base,
    keepsRecord: true,
    updatesScore: false,
    keepsCourseRecord: false,
    scoreboard: 'assisted' as const,
  };
  switch (ruleset) {
    case 'lr2': {
      const slot = findings.find((finding) => finding.lr2Slot !== undefined)?.lr2Slot;
      if (slot === undefined) return { ...assisted, recordSlot: 'main', lamp: { rule: 'cap', lamp: 'EASY' } };
      const forceEasy = findings.some(
        (finding) => finding.lr2Slot === undefined && !(slot === 'd-battle' && finding.option === 'auto-scratch'),
      );
      return {
        ...assisted,
        recordSlot: slot,
        ...(forceEasy ? { lamp: { rule: 'cap' as const, lamp: 'EASY' as const } } : {}),
      };
    }
    case 'beatoraja':
      return {
        ...assisted,
        recordSlot: 'main',
        lamp: { rule: 'replace', lamp: assistClass === 'light' ? 'LIGHT_ASSIST_EASY' : 'ASSIST_EASY' },
      };
    case 'dx':
    case 'plugout':
      return { ...assisted, recordSlot: 'main', lamp: { rule: 'replace', lamp: 'ASSIST_EASY' } };
  }
}

/** {@link resolveRecordPolicy} of a recorded play, under `ruleset` (the ruleset it was played under by default). */
export function resolveReplayRecordPolicy(replay: AssistReplay, ruleset?: RulesetId): RecordPolicy {
  return resolveRecordPolicy(classifyReplayAssists(replay), ruleset ?? replay.play.rules.ruleset);
}

/** The lamp a play keeps under `policy`: unchanged without a lamp rule and for NO PLAY and FAILED. */
export function applyRecordPolicyLamp(lamp: ClearLamp, policy: Pick<RecordPolicy, 'lamp'>): ClearLamp {
  if (policy.lamp === undefined || lamp === 'NO_PLAY' || lamp === 'FAILED') return lamp;
  if (policy.lamp.rule === 'replace') return policy.lamp.lamp;
  return compareClearLamps(lamp, policy.lamp.lamp) > 0 ? policy.lamp.lamp : lamp;
}
