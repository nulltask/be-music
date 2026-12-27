import type { BeMusicReplay } from '@be-music/player-engine/replay';
import type { RulesetId } from '@be-music/player-engine/ruleset';
// The play options the player hands to every screen and play: the full `PlayOptions`, kept here rather than read back
// from the select screen. The Options dialog holds some of them itself (auto play, gauge, lane options, assists, sort and
// filters, hi-speed, covers, BGA and the score graph); the rest (the 2P gauge) are only
// changed on a select screen, and live here between screens, so a select screen made again (another skin system or
// theme) starts from them.

import { resolvePlayOptions, type PlayOptions } from '@be-music/player-scene-model';
import type { PlayerGUIState } from '../types.ts';

/** The play options the Options dialog holds itself, under its own names (`gauge` is `gauge1P`). */
export type GUIPlayOptions = Pick<
  PlayerGUIState,
  | 'autoPlay'
  | 'gauge'
  | 'hRandomThresholdBPM'
  | 'randomSeed1P'
  | 'randomSeed2P'
  | 'randomFixedLane1P'
  | 'randomFixedLane2P'
  | 'lr2RandomScratch1P'
  | 'lr2RandomScratch2P'
  | 'random1P'
  | 'random2P'
  | 'dpFlip'
  | 'bpmGuide'
  | 'bpmChangeWarning'
  | 'guideSE'
  | 'windowHold'
  | 'judgeCounts'
  | 'judgeDetailSplit'
  | 'judgeDetail'
  | 'judgeTargetDiff'
  | 'scoreTargetRate'
  | 'judgePosition'
  | 'judgeDisplay'
  | 'laneBrightness'
  | 'scoreTarget'
  | 'markProcessedNotes'
  | 'showJudgeArea'
  | 'lr2AddMines'
  | 'lr2AddLongNotes'
  | 'lr2Loudness'
  | 'lr2AddNotes'
  | 'lr2Gambol'
  | 'lr2SideJump'
  | 'lr2SpiralEffect'
  | 'lr2Wave'
  | 'lr2SinCurve'
  | 'lr2Nabeatsu'
  | 'lr2Heartbeat'
  | 'lr2Char'
  | 'lr2SuperLoop'
  | 'lr2Tornado'
  | 'lr2Earthquake'
  | 'lr2Acceleration'
  | 'autoScratchNotes'
  | 'playSide'
  | 'judgeTimingAutoAdjust'
  | 'visualConstant'
  | 'lift1P'
  | 'lift2P'
  | 'liftOn1P'
  | 'liftOn2P'
  | 'noteDurationMs'
  | 'constantFadeMs'
  | 'judgeTimingMs'
  | 'normalHiSpeedLevel'
  | 'classicHiSpeed'
  | 'floatingHiSpeed'
  | 'fixedDisplayArea'
  | 'judgeAlgorithm'
  | 'scrollSection'
  | 'scrollRate'
  | 'scrollModifier'
  | 'mineModifier'
  | 'crazyJudge'
  | 'crazyHellJudge'
  | 'crazyAddMine'
  | 'crazyNotes'
  | 'gaugeAutoShift'
  | 'bmsonTotalMode'
  | 'openingMeasure'
  | 'bottomShiftableGauge'
  | 'longNoteModifier'
  | 'longNoteRate'
  | 'longNoteOverride'
  | 'sevenToNinePattern'
  | 'sevenToNineType'
  | 'battleMode'
  | 'dBattleScratch'
  | 'gauge2P'
  | 'mRan1P'
  | 'mRan2P'
  | 'longNoteMode'
  | 'customJudge'
  | 'practice'
  | 'practiceGauge'
  | 'practiceGaugeCategory'
  | 'practiceStartGauge'
  | 'practiceJudgeRank'
  | 'practiceTotal'
  | 'practiceRestBefore'
  | 'practiceRestAfter'
  | 'practiceCarriedLongNotes'
  | 'customJudgeKeyPerfectGreat'
  | 'customJudgeKeyGreat'
  | 'customJudgeKeyGood'
  | 'customJudgeScratchPerfectGreat'
  | 'customJudgeScratchGreat'
  | 'customJudgeScratchGood'
  | 'customJudgeLongNoteMargin'
  | 'lr2ExtraMode'
  | 'lr2ExtraLevel'
  | 'extraNoteDepth'
  | 'extraNoteScratch'
  | 'autoScratch1P'
  | 'autoScratch2P'
  | 'sort'
  | 'keysFilter'
  | 'difficultyFilter'
  | 'hiSpeed'
  | 'hsFix'
  | 'displayAreaInfo'
  | 'bga'
  | 'bgaSize'
  | 'scoreGraph'
  | 'hiddenSudden1P'
  | 'hiddenSudden2P'
  | 'laneCover'
  | 'shutter'
>;

/** The Options dialog's play options as `PlayOptions` fields. */
export function playOptionsFromGUI(state: Readonly<GUIPlayOptions>): Partial<PlayOptions> {
  return {
    autoPlay: state.autoPlay,
    gauge1P: state.gauge,
    random1P: state.random1P,
    hRandomThresholdBPM: state.hRandomThresholdBPM,
    randomSeed1P: state.randomSeed1P,
    randomSeed2P: state.randomSeed2P,
    randomFixedLane1P: state.randomFixedLane1P,
    randomFixedLane2P: state.randomFixedLane2P,
    lr2RandomScratch1P: state.lr2RandomScratch1P,
    lr2RandomScratch2P: state.lr2RandomScratch2P,
    random2P: state.random2P,
    dpFlip: state.dpFlip,
    bpmGuide: state.bpmGuide,
    bpmChangeWarning: state.bpmChangeWarning,
    guideSE: state.guideSE,
    windowHold: state.windowHold,
    judgeCounts: state.judgeCounts,
    judgeDetailSplit: state.judgeDetailSplit,
    judgeDetail: state.judgeDetail,
    judgeTargetDiff: state.judgeTargetDiff,
    scoreTargetRate: state.scoreTargetRate,
    judgePosition: state.judgePosition,
    judgeDisplay: state.judgeDisplay,
    laneBrightness: state.laneBrightness,
    scoreTarget: state.scoreTarget,
    markProcessedNotes: state.markProcessedNotes,
    showJudgeArea: state.showJudgeArea,
    lr2AddMines: state.lr2AddMines,
    lr2AddLongNotes: state.lr2AddLongNotes,
    lr2Loudness: state.lr2Loudness,
    lr2AddNotes: state.lr2AddNotes,
    lr2Gambol: state.lr2Gambol,
    lr2SideJump: state.lr2SideJump,
    lr2SpiralEffect: state.lr2SpiralEffect,
    lr2Wave: state.lr2Wave,
    lr2SinCurve: state.lr2SinCurve,
    lr2Nabeatsu: state.lr2Nabeatsu,
    lr2Heartbeat: state.lr2Heartbeat,
    lr2Char: state.lr2Char,
    lr2SuperLoop: state.lr2SuperLoop,
    lr2Tornado: state.lr2Tornado,
    lr2Earthquake: state.lr2Earthquake,
    lr2Acceleration: state.lr2Acceleration,
    autoScratchNotes: state.autoScratchNotes,
    playSide: state.playSide,
    judgeTimingAutoAdjust: state.judgeTimingAutoAdjust,
    visualConstant: state.visualConstant,
    noteDurationMs: state.noteDurationMs,
    lift1P: state.lift1P,
    lift2P: state.lift2P,
    liftOn1P: state.liftOn1P,
    liftOn2P: state.liftOn2P,

    constantFadeMs: state.constantFadeMs,
    judgeTimingMs: state.judgeTimingMs,
    normalHiSpeedLevel: state.normalHiSpeedLevel,
    classicHiSpeed: state.classicHiSpeed,
    floatingHiSpeed: state.floatingHiSpeed,
    fixedDisplayArea: state.fixedDisplayArea,
    judgeAlgorithm: state.judgeAlgorithm,
    longNoteModifier: state.longNoteModifier,
    longNoteRate: state.longNoteRate,
    longNoteOverride: state.longNoteOverride,
    sevenToNinePattern: state.sevenToNinePattern,
    sevenToNineType: state.sevenToNineType,
    battleMode: state.battleMode,
    dBattleScratch: state.dBattleScratch,
    gauge2P: state.gauge2P,
    mRan1P: state.mRan1P,
    mRan2P: state.mRan2P,
    longNoteMode: state.longNoteMode,
    customJudge: state.customJudge,
    practice: state.practice,
    practiceGauge: state.practiceGauge,
    practiceGaugeCategory: state.practiceGaugeCategory,
    practiceStartGauge: state.practiceStartGauge,
    practiceJudgeRank: state.practiceJudgeRank,
    practiceTotal: state.practiceTotal,
    practiceRestBefore: state.practiceRestBefore,
    practiceRestAfter: state.practiceRestAfter,
    practiceCarriedLongNotes: state.practiceCarriedLongNotes,
    customJudgeKeyPerfectGreat: state.customJudgeKeyPerfectGreat,
    customJudgeKeyGreat: state.customJudgeKeyGreat,
    customJudgeKeyGood: state.customJudgeKeyGood,
    customJudgeScratchPerfectGreat: state.customJudgeScratchPerfectGreat,
    customJudgeScratchGreat: state.customJudgeScratchGreat,
    customJudgeScratchGood: state.customJudgeScratchGood,
    customJudgeLongNoteMargin: state.customJudgeLongNoteMargin,
    lr2ExtraMode: state.lr2ExtraMode,
    lr2ExtraLevel: state.lr2ExtraLevel,
    extraNoteDepth: state.extraNoteDepth,
    extraNoteScratch: state.extraNoteScratch,
    mineModifier: state.mineModifier,
    crazyJudge: state.crazyJudge,
    crazyHellJudge: state.crazyHellJudge,
    crazyAddMine: state.crazyAddMine,
    crazyNotes: state.crazyNotes,
    scrollModifier: state.scrollModifier,
    scrollSection: state.scrollSection,
    scrollRate: state.scrollRate,
    gaugeAutoShift: state.gaugeAutoShift,
    bmsonTotalMode: state.bmsonTotalMode,
    openingMeasure: state.openingMeasure,
    bottomShiftableGauge: state.bottomShiftableGauge,
    autoScratch1P: state.autoScratch1P,
    autoScratch2P: state.autoScratch2P,
    sort: state.sort,
    keysFilter: state.keysFilter,
    difficultyFilter: state.difficultyFilter,
    hiSpeed: state.hiSpeed,
    hsFix: state.hsFix,
    displayAreaInfo: state.displayAreaInfo,
    bga: state.bga,
    bgaSize: state.bgaSize,
    scoreGraph: state.scoreGraph,
    hiddenSudden1P: state.hiddenSudden1P,
    hiddenSudden2P: state.hiddenSudden2P,
    laneCover: state.laneCover,
    shutter: state.shutter,
  };
}

/**
 * Mirrors a select screen's play options (an LR2 panel, a skin's buttons) into the Options dialog's state, so both surfaces
 * agree. The hi-speed is left to the caller, which also remembers it for the next visit.
 */
export function copyPlayOptionsToGUI(options: Readonly<PlayOptions>, state: GUIPlayOptions): void {
  state.hsFix = options.hsFix;
  state.displayAreaInfo = options.displayAreaInfo;
  state.bga = options.bga;
  state.bgaSize = options.bgaSize;
  state.scoreGraph = options.scoreGraph;
  state.hiddenSudden1P = options.hiddenSudden1P;
  state.hiddenSudden2P = options.hiddenSudden2P;
  state.laneCover = options.laneCover;
  state.shutter = options.shutter;
  state.autoPlay = options.autoPlay;
  state.gauge = options.gauge1P;
  state.random1P = options.random1P;
  state.hRandomThresholdBPM = options.hRandomThresholdBPM;
  state.randomSeed1P = options.randomSeed1P;
  state.randomSeed2P = options.randomSeed2P;
  state.randomFixedLane1P = options.randomFixedLane1P;
  state.randomFixedLane2P = options.randomFixedLane2P;
  state.lr2RandomScratch1P = options.lr2RandomScratch1P;
  state.lr2RandomScratch2P = options.lr2RandomScratch2P;
  state.random2P = options.random2P;
  state.dpFlip = options.dpFlip;
  state.bpmGuide = options.bpmGuide;
  state.bpmChangeWarning = options.bpmChangeWarning;
  state.guideSE = options.guideSE;
  state.windowHold = options.windowHold;
  state.judgeCounts = options.judgeCounts;
  state.judgeDetailSplit = options.judgeDetailSplit;
  state.judgeDetail = options.judgeDetail;
  state.judgeTargetDiff = options.judgeTargetDiff;
  state.scoreTargetRate = options.scoreTargetRate;
  state.judgePosition = options.judgePosition;
  state.judgeDisplay = options.judgeDisplay;
  state.laneBrightness = options.laneBrightness;
  state.scoreTarget = options.scoreTarget;
  state.markProcessedNotes = options.markProcessedNotes;
  state.showJudgeArea = options.showJudgeArea;
  state.lr2AddMines = options.lr2AddMines;
  state.lr2AddLongNotes = options.lr2AddLongNotes;
  state.lr2Loudness = options.lr2Loudness;
  state.lr2AddNotes = options.lr2AddNotes;
  state.lr2Gambol = options.lr2Gambol;
  state.lr2SideJump = options.lr2SideJump;
  state.lr2SpiralEffect = options.lr2SpiralEffect;
  state.lr2Wave = options.lr2Wave;
  state.lr2SinCurve = options.lr2SinCurve;
  state.lr2Nabeatsu = options.lr2Nabeatsu;
  state.lr2Heartbeat = options.lr2Heartbeat;
  state.lr2Char = options.lr2Char;
  state.lr2SuperLoop = options.lr2SuperLoop;
  state.lr2Tornado = options.lr2Tornado;
  state.lr2Earthquake = options.lr2Earthquake;
  state.lr2Acceleration = options.lr2Acceleration;
  state.autoScratchNotes = options.autoScratchNotes;
  state.playSide = options.playSide;
  state.judgeTimingAutoAdjust = options.judgeTimingAutoAdjust;
  state.visualConstant = options.visualConstant;
  state.noteDurationMs = options.noteDurationMs;
  state.lift1P = options.lift1P;
  state.lift2P = options.lift2P;
  state.liftOn1P = options.liftOn1P;
  state.liftOn2P = options.liftOn2P;

  state.constantFadeMs = options.constantFadeMs;
  state.judgeTimingMs = options.judgeTimingMs;
  state.normalHiSpeedLevel = options.normalHiSpeedLevel;
  state.classicHiSpeed = options.classicHiSpeed;
  state.floatingHiSpeed = options.floatingHiSpeed;
  state.fixedDisplayArea = options.fixedDisplayArea;
  state.judgeAlgorithm = options.judgeAlgorithm;
  state.longNoteModifier = options.longNoteModifier;
  state.longNoteRate = options.longNoteRate;
  state.longNoteOverride = options.longNoteOverride;
  state.sevenToNinePattern = options.sevenToNinePattern;
  state.sevenToNineType = options.sevenToNineType;
  state.battleMode = options.battleMode;
  state.dBattleScratch = options.dBattleScratch;
  state.gauge2P = options.gauge2P;
  state.mRan1P = options.mRan1P;
  state.mRan2P = options.mRan2P;
  state.longNoteMode = options.longNoteMode;
  state.customJudge = options.customJudge;
  state.practice = options.practice;
  state.practiceGauge = options.practiceGauge;
  state.practiceGaugeCategory = options.practiceGaugeCategory;
  state.practiceStartGauge = options.practiceStartGauge;
  state.practiceJudgeRank = options.practiceJudgeRank;
  state.practiceTotal = options.practiceTotal;
  state.practiceRestBefore = options.practiceRestBefore;
  state.practiceRestAfter = options.practiceRestAfter;
  state.practiceCarriedLongNotes = options.practiceCarriedLongNotes;
  state.customJudgeKeyPerfectGreat = options.customJudgeKeyPerfectGreat;
  state.customJudgeKeyGreat = options.customJudgeKeyGreat;
  state.customJudgeKeyGood = options.customJudgeKeyGood;
  state.customJudgeScratchPerfectGreat = options.customJudgeScratchPerfectGreat;
  state.customJudgeScratchGreat = options.customJudgeScratchGreat;
  state.customJudgeScratchGood = options.customJudgeScratchGood;
  state.customJudgeLongNoteMargin = options.customJudgeLongNoteMargin;
  state.lr2ExtraMode = options.lr2ExtraMode;
  state.lr2ExtraLevel = options.lr2ExtraLevel;
  state.extraNoteDepth = options.extraNoteDepth;
  state.extraNoteScratch = options.extraNoteScratch;
  state.mineModifier = options.mineModifier;
  state.crazyJudge = options.crazyJudge;
  state.crazyHellJudge = options.crazyHellJudge;
  state.crazyAddMine = options.crazyAddMine;
  state.crazyNotes = options.crazyNotes;
  state.scrollModifier = options.scrollModifier;
  state.scrollSection = options.scrollSection;
  state.scrollRate = options.scrollRate;
  state.gaugeAutoShift = options.gaugeAutoShift;
  state.bmsonTotalMode = options.bmsonTotalMode;
  state.openingMeasure = options.openingMeasure;
  state.bottomShiftableGauge = options.bottomShiftableGauge;
  state.autoScratch1P = options.autoScratch1P;
  state.autoScratch2P = options.autoScratch2P;
  state.sort = options.sort;
  state.keysFilter = options.keysFilter;
  state.difficultyFilter = options.difficultyFilter;
}

/**
 * The full play options in force, over `DEFAULT_PLAY_OPTIONS`. It takes every change from both surfaces: the select
 * screen's own (`on.playOptions`, its whole set) and the Options dialog's (one option at a time). Each change is checked
 * as the select screen checks it (`resolvePlayOptions`), so the two never drift apart.
 */
export class PlayOptionsService {
  private options: PlayOptions;
  private previousArrangement: { chartId: string; replay: Pick<BeMusicReplay, 'chart' | 'play'> } | undefined;
  private fixedArrangement: { chartId: string; replay: Pick<BeMusicReplay, 'chart' | 'play'> } | undefined;

  /** Retain the previous play's exact arrangement, including source control-flow draws, under any judge rules. */
  public rememberArrangement(chartId: string, replay: BeMusicReplay | undefined): void {
    if (replay === undefined) return;
    this.previousArrangement = { chartId, replay: structuredClone({ chart: replay.chart, play: replay.play }) };
  }

  /**
   * Pin the previous layout for a fresh play on the same chart; no recorded inputs are replayed. Only a play under the
   * same judge rules (`ruleset`) is reused: its options were chosen for them.
   */
  public reusePreviousArrangement(ruleset: RulesetId): Partial<PlayOptions> | undefined {
    const previous = this.previousArrangement;
    if (!previous || (previous.replay.play.judgeRuleset ?? 'lr2') !== ruleset) return undefined;
    const play = previous.replay.play;
    const source = resolvePlayOptions({
      ...play.options,
      random1P: play.randomLane?.p1 ?? play.options?.random1P,
      random2P: play.randomLane?.p2 ?? play.options?.random2P,
      dpFlip: play.dpFlip ?? play.options?.dpFlip,
      longNoteModifier: play.longNoteModifier ?? play.options?.longNoteModifier,
      longNoteRate: play.longNoteRate ?? play.options?.longNoteRate,
      longNoteOverride: play.longNoteOverride ?? play.options?.longNoteOverride,
      sevenToNinePattern: play.sevenToNinePattern ?? 0,
      sevenToNineType: play.sevenToNineType ?? 0,
      hRandomThresholdBPM: play.sevenToNineThresholdBPM ?? play.options?.hRandomThresholdBPM,
      battleMode: play.battleMode ?? 'OFF',
      dBattleScratch: play.dBattleScratch ?? false,
      lr2AddNotes: play.lr2Mania?.addNotes ?? 0,
      lr2Loudness: play.lr2Mania?.loudness ?? 0,
      lr2AddLongNotes: play.lr2Mania?.addLongNotes ?? 0,
      lr2AddMines: play.lr2Mania?.addMines ?? 0,
      lr2ExtraMode: play.lr2ExtraMode ?? false,
      lr2ExtraLevel: play.lr2ExtraLevel ?? 0,
      extraNoteDepth: play.extraNoteDepth ?? 0,
      extraNoteScratch: play.extraNoteScratch ?? false,
      // A play recorded with nanasigroove's ADDMINE (`NANASI_ADD`) restores it as its own option, beside the Mines choice.
      mineModifier:
        play.mineModifier === 'NANASI_ADD'
          ? play.options?.mineModifier
          : (play.mineModifier ?? play.options?.mineModifier),
      crazyAddMine: play.mineModifier === undefined ? play.options?.crazyAddMine : play.mineModifier === 'NANASI_ADD',
      scrollModifier: play.scrollModifier ?? play.options?.scrollModifier,
      scrollSection: play.scrollSection ?? play.options?.scrollSection,
      scrollRate: play.scrollRate ?? play.options?.scrollRate,
    });
    const changes: Partial<PlayOptions> = {};
    for (const key of ARRANGEMENT_OPTIONS) Object.assign(changes, { [key]: source[key] });
    this.update(changes);
    this.fixedArrangement = structuredClone(previous);
    return changes;
  }

  /** Stop pinning the previous layout; explicit seed settings still apply. */
  public clearArrangement(): void {
    this.fixedArrangement = undefined;
  }

  /** A chart-specific copy prevents a reused layout from leaking to another chart. */
  public arrangementFor(chartId: string): Pick<BeMusicReplay, 'chart' | 'play'> | undefined {
    return this.fixedArrangement?.chartId === chartId ? structuredClone(this.fixedArrangement.replay) : undefined;
  }

  public constructor(initial: Readonly<Partial<PlayOptions>> = {}) {
    this.options = resolvePlayOptions(initial);
  }

  /** The play options in force, as a copy: what a select screen starts from, and what a decide screen and a play take. */
  public get current(): PlayOptions {
    return { ...this.options };
  }

  /**
   * Takes `changes` over the options in force. An option given a value it does not take goes back to its default, as
   * on the select screen.
   */
  public update(changes: Readonly<Partial<PlayOptions>>): void {
    const next = resolvePlayOptions({ ...this.options, ...changes });
    if (ARRANGEMENT_OPTIONS.some((key) => next[key] !== this.options[key])) this.clearArrangement();
    this.options = next;
  }
}

const ARRANGEMENT_OPTIONS = [
  'random1P',
  'random2P',
  'randomSeed1P',
  'randomSeed2P',
  'randomFixedLane1P',
  'randomFixedLane2P',
  'lr2RandomScratch1P',
  'lr2RandomScratch2P',
  'dpFlip',
  'hRandomThresholdBPM',
  'longNoteModifier',
  'longNoteRate',
  'longNoteOverride',
  'sevenToNinePattern',
  'sevenToNineType',
  'battleMode',
  'dBattleScratch',
  'mRan1P',
  'mRan2P',
  'lr2ExtraMode',
  'lr2AddNotes',
  'lr2Loudness',
  'lr2AddLongNotes',
  'lr2AddMines',
  'lr2ExtraLevel',
  'extraNoteDepth',
  'extraNoteScratch',
  'mineModifier',
  'crazyJudge',
  'crazyHellJudge',
  'crazyAddMine',
  'crazyNotes',
  'scrollModifier',
  'scrollSection',
  'scrollRate',
] as const satisfies readonly (keyof PlayOptions)[];
