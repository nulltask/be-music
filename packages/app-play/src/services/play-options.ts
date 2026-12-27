import type { BeMusicReplay } from '@be-music/player-engine/replay';
import type { RulesetId } from '@be-music/player-engine/ruleset';
// The play options the player hands to every screen and play: the full `PlayOptions`, kept here rather than read back
// from the select screen. The Options dialog holds some of them itself (auto play, gauge, lane options, assists, sort and
// filters, hi-speed, covers, BGA and the score graph); the rest (the 2P gauge) are only
// changed on a select screen, and live here between screens, so a select screen made again (another skin system or
// theme) starts from them.

import { resolvePlayOptions, type PlayOptions } from '@be-music/player-scene-model';
import type { PlayerGUIState } from '../types.ts';

/** The play options the Options dialog holds itself, under the same name on both sides. */
const SHARED_PLAY_OPTIONS = [
  'autoPlay',
  'hRandomThresholdBPM',
  'randomSeed1P',
  'randomSeed2P',
  'randomFixedLane1P',
  'randomFixedLane2P',
  'lr2RandomScratch1P',
  'lr2RandomScratch2P',
  'random1P',
  'random2P',
  'dpFlip',
  'bpmGuide',
  'bpmChangeWarning',
  'guideSE',
  'windowHold',
  'judgeCounts',
  'judgeDetailSplit',
  'judgeDetail',
  'judgeTargetDiff',
  'scoreTargetRate',
  'judgePosition',
  'judgeDisplay',
  'laneBrightness',
  'scoreTarget',
  'markProcessedNotes',
  'showJudgeArea',
  'lr2AddMines',
  'lr2AddLongNotes',
  'lr2Loudness',
  'lr2AddNotes',
  'lr2Gambol',
  'lr2SideJump',
  'lr2SpiralEffect',
  'lr2Wave',
  'lr2SinCurve',
  'lr2Nabeatsu',
  'lr2Heartbeat',
  'lr2Char',
  'lr2SuperLoop',
  'lr2Tornado',
  'lr2Earthquake',
  'lr2Acceleration',
  'autoScratchNotes',
  'playSide',
  'judgeTimingAutoAdjust',
  'visualConstant',
  'lift1P',
  'lift2P',
  'liftOn1P',
  'liftOn2P',
  'noteDurationMs',
  'constantFadeMs',
  'judgeTimingMs',
  'normalHiSpeedLevel',
  'classicHiSpeed',
  'floatingHiSpeed',
  'fixedDisplayArea',
  'judgeAlgorithm',
  'scrollSection',
  'scrollRate',
  'scrollModifier',
  'mineModifier',
  'crazyJudge',
  'crazyHellJudge',
  'crazyAddMine',
  'crazyNotes',
  'gaugeAutoShift',
  'bmsonTotalMode',
  'openingMeasure',
  'bottomShiftableGauge',
  'longNoteModifier',
  'longNoteRate',
  'longNoteOverride',
  'sevenToNinePattern',
  'sevenToNineType',
  'battleMode',
  'dBattleScratch',
  'gauge2P',
  'mRan1P',
  'mRan2P',
  'longNoteMode',
  'customJudge',
  'practice',
  'practiceGauge',
  'practiceGaugeCategory',
  'practiceStartGauge',
  'practiceJudgeRank',
  'practiceTotal',
  'practiceRestBefore',
  'practiceRestAfter',
  'practiceCarriedLongNotes',
  'customJudgeKeyPerfectGreat',
  'customJudgeKeyGreat',
  'customJudgeKeyGood',
  'customJudgeScratchPerfectGreat',
  'customJudgeScratchGreat',
  'customJudgeScratchGood',
  'customJudgeLongNoteMargin',
  'lr2ExtraMode',
  'lr2ExtraLevel',
  'extraNoteDepth',
  'extraNoteScratch',
  'autoScratch1P',
  'autoScratch2P',
  'sort',
  'keysFilter',
  'difficultyFilter',
  'hsFix',
  'displayAreaInfo',
  'bga',
  'bgaSize',
  'scoreGraph',
  'hiddenSudden1P',
  'hiddenSudden2P',
  'laneCover',
  'shutter',
] as const satisfies readonly (keyof PlayOptions & keyof PlayerGUIState)[];

type SharedPlayOption = (typeof SHARED_PLAY_OPTIONS)[number];

/** Takes no type but `never`, so it does not compile for an option left out of {@link SHARED_PLAY_OPTIONS}. */
type NoneLeftOut<Missing extends never> = Missing;

/** Every option both sides hold under one name is in the list; the caller mirrors the hi-speed. */
export type UnlistedPlayOption = NoneLeftOut<
  Exclude<keyof PlayOptions & keyof PlayerGUIState, SharedPlayOption | 'hiSpeed'>
>;

/** The play options the Options dialog holds itself, under its own names (`gauge` is `gauge1P`). */
export type GUIPlayOptions = Pick<PlayerGUIState, SharedPlayOption | 'gauge' | 'hiSpeed'>;

/** The {@link SHARED_PLAY_OPTIONS} `from` has. */
function sharedPlayOptions(from: Readonly<Partial<PlayOptions>>): Partial<Pick<PlayOptions, SharedPlayOption>> {
  return Object.fromEntries(
    SHARED_PLAY_OPTIONS.filter((key) => from[key] !== undefined).map((key) => [key, from[key]]),
  );
}

/** The Options dialog's play options as `PlayOptions` fields. */
export function playOptionsFromGUI(state: Readonly<GUIPlayOptions>): Partial<PlayOptions> {
  const { gauge, hiSpeed, ...shared } = state;
  return { ...sharedPlayOptions(shared), gauge1P: gauge, hiSpeed };
}

/**
 * Mirrors play options (a select screen's whole set, or the ones a change sets) into the Options dialog's state, so it
 * shows and saves what is in force. The hi-speed is left to the caller, which also remembers it for the next visit.
 */
export function copyPlayOptionsToGUI(options: Readonly<Partial<PlayOptions>>, state: GUIPlayOptions): void {
  const mirrored: Partial<GUIPlayOptions> = sharedPlayOptions(options);
  if (options.gauge1P !== undefined) mirrored.gauge = options.gauge1P;
  Object.assign(state, mirrored);
}

/**
 * The full play options in force, over `DEFAULT_PLAY_OPTIONS`. It takes every change from both surfaces: the select
 * screen's own (`on.playOptions`, its whole set) and the Options dialog's (one option at a time). Each change is checked
 * as the select screen checks it (`resolvePlayOptions`), so the two never drift apart.
 */
export class PlayOptionsService {
  private options: PlayOptions;
  private readonly gui: GUIPlayOptions | undefined;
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

  /** With `gui`, the Options dialog's state, every change is mirrored into it, whoever makes it. */
  public constructor(initial: Readonly<Partial<PlayOptions>> = {}, gui?: GUIPlayOptions) {
    this.options = resolvePlayOptions(initial);
    this.gui = gui;
  }

  /** The play options in force, as a copy: what a select screen starts from, and what a decide screen and a play take. */
  public get current(): PlayOptions {
    return { ...this.options };
  }

  /**
   * Takes `changes` over the options in force. An option given a value it does not take goes back to its default, as
   * on the select screen. The Options dialog's state follows, except for the hi-speed ({@link copyPlayOptionsToGUI}).
   */
  public update(changes: Readonly<Partial<PlayOptions>>): void {
    const next = resolvePlayOptions({ ...this.options, ...changes });
    if (ARRANGEMENT_OPTIONS.some((key) => next[key] !== this.options[key])) this.clearArrangement();
    this.options = next;
    if (this.gui === undefined) return;
    const keys = Object.keys(changes) as (keyof PlayOptions)[];
    copyPlayOptionsToGUI(Object.fromEntries(keys.map((key) => [key, next[key]])), this.gui);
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
