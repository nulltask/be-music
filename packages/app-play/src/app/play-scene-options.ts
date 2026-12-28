// What a play is made with, apart from its chart, its kit and where it leads (`createPlayScene`): the Options dialog's
// picks and the play options in force, with a course's lane limits, a replay's recorded setup and the tempo the play
// runs at. Pure, so the rules are tested without a scene.

import type { ChartFileHashes } from '@be-music/player-browser/collection';
import type { PlaySceneCourse, PlaySceneSettings } from '@be-music/player-browser/host';
import {
  resolveCourseLongNoteOverride,
  resolveCourseStagePlaySettings,
  resolveLR2GradeCoursePlaySettings,
  resolveCourseStageSettings,
} from '@be-music/player-engine/course';
import type { BeMusicReplay, ReplayRecorderInfo } from '@be-music/player-engine/replay';
import {
  resolvePlayOptions,
  resolveCourseView,
  type PlayOptionOf,
  type PlayOptions,
} from '@be-music/player-scene-model';
import { withoutUndefined, type NoneLeftOut } from '@be-music/shared-utils/core';
import type { ActiveCourse, CourseStagePlay } from '../course-flow.ts';
import { tempoFromPercent } from '../play-tempo-settings.ts';
import type { PlayerGUIState } from '../types.ts';
import type { NonstopPlay } from './routes/nonstop.ts';

/** The Options dialog's state a play is made with: its lane, gauge, tempo, audio and debug options. */
export type PlaySceneGUIState = Pick<
  PlayerGUIState,
  | 'autoPlay'
  | 'random1P'
  | 'random2P'
  | 'dpFlip'
  | 'gauge'
  | 'autoScratch1P'
  | 'autoScratch2P'
  | 'anyKey'
  | 'laneKeys'
  | 'playSide'
  | 'controlKeys'
  | 'actionKeys'
  | 'builtInControlScheme'
  | 'replayView'
  | 'replayDeviceNames'
  | 'tempoEnabled'
  | 'tempoPercent'
  | 'tempoPitchMode'
  | 'tempoStretchAlgorithm'
  | 'judgeRuleset'
  | 'autoPauseOnBlur'
  | 'hiSpeed'
  | 'judgeTimingMs'
  | 'normalHiSpeedLevel'
  | 'keyVolume'
  | 'bgmVolume'
  | 'loudnessNormalization'
  | 'outputBuffer'
  | 'outputLatencyCompensation'
  | 'loudnessOffsetDb'
  | 'compressor'
  | 'compressorEngine'
  | 'compressorKey'
  | 'compressorBGM'
  | 'compressorMaster'
  | 'bgaResizeMaxEdgePx'
  | 'bgaUseWebCodecs'
  | 'bgaTranscodeQuality'
  | 'showInvisibleNotes'
  | 'guideStop'
  | 'guideScroll'
  | 'guideSpeed'
>;

export interface PlaySceneOptionsInput {
  /** The Options dialog's state. */
  readonly guiState: PlaySceneGUIState;
  /** The play options in force (`PlayOptionsService.current`): the covers, HS-FIX, BGA and score graph. */
  readonly playOptions: PlayOptions;
  /** The start's AUTO; the Options dialog's when it set none. */
  readonly autoPlay?: boolean;
  /** A replay to play back instead of the player's input. */
  readonly replay?: BeMusicReplay;
  readonly fixedArrangement?: Pick<BeMusicReplay, 'chart' | 'play'>;
  /** The chart file's hashes, which the replay records. */
  readonly chartHashes?: ChartFileHashes;
  /** The EXPERT / GRADE course stage this play is. */
  readonly courseStage?: CourseStagePlay;
  /** The EXPERT / GRADE course being played, whose run limits a stage's lane options. */
  readonly activeCourse?: Pick<ActiveCourse, 'run'>;
  /** The NONSTOP course whose stitched chart this play is. */
  readonly nonstop?: NonstopPlay;
  /** The compressor's parameters as the Options dialog tunes them. */
  readonly audioCompressorParams: PlaySceneSettings['audioCompressorParams'];
  /** The compressor architecture every play mounts with (`?compressor=`). */
  readonly audioCompressorMode: 'split' | 'legacy';
  /** This app as the recorder of its replays. */
  readonly replayRecorder: Omit<ReplayRecorderInfo, 'engine'>;
}

/** The settings the play route adds: the skin's place, the layout and the ghost. */
type SetByThePlayRoute = 'skinAdjust' | 'layoutMode' | 'ghost' | 'ghostMode';

/** The settings `createPlayScene` works out itself, from the play options, its kit and its own options. */
type SetByTheScene =
  | 'recordingOptionState'
  | 'controlScheme'
  | 'coverKeys'
  | 'windowHold'
  | 'guideSounds'
  | 'lr2Gambol'
  | 'customJudge'
  | 'gauge2P'
  | 'mRan1P'
  | 'mRan2P'
  | 'longNoteMode'
  | 'lr2Mania'
  | 'allowSeek'
  | 'skipIntro'
  | 'autoPlaySwitch'
  | 'practice'
  | 'practiceRange';

/** The settings this app leaves at their defaults: an embedded player's, and ones no app sets. */
type LeftAtTheDefault = 'hiSpeedMax' | 'playAudioTail' | 'coverStart' | 'loudnessAnalysisWaitMs';

/** The settings {@link resolvePlaySceneOptions} decides: a setting added to the scene has to be here or in a list above. */
type DecidedSettings = Omit<PlaySceneSettings, SetByThePlayRoute | SetByTheScene | LeftAtTheDefault>;

/**
 * The options a replay plays as recorded without a setting of their own: `gauge` is `gauge1P`, and the scene reads the
 * others from the replay itself.
 */
type ReadFromTheReplay =
  | 'gauge1P'
  | 'gauge2P'
  | 'mRan1P'
  | 'mRan2P'
  | 'longNoteMode'
  | 'lr2AddNotes'
  | 'lr2Loudness'
  | 'lr2AddLongNotes'
  | 'lr2AddMines'
  | 'lr2Gambol'
  | 'customJudge'
  | 'customJudgeKeyPerfectGreat'
  | 'customJudgeKeyGreat'
  | 'customJudgeKeyGood'
  | 'customJudgeScratchPerfectGreat'
  | 'customJudgeScratchGreat'
  | 'customJudgeScratchGood'
  | 'customJudgeLongNoteMargin';

/**
 * No option that shapes or judges a play is left out: one that is neither a setting here nor read from the replay would
 * play a replay with the viewer's own choice.
 */
export type OptionMissingFromAReplay = NoneLeftOut<
  Exclude<PlayOptionOf<'arrangement' | 'judge'>, keyof DecidedSettings | ReadFromTheReplay>
>;

/** A play's settings and course, and the AUTO and tempo it runs with, which its record keys depend on. */
export interface PlaySceneOptions {
  readonly autoPlay: boolean;
  /** The tempo the play starts at: the slider's, a replay's recorded one, or 1 on an LR2 GRADE course. */
  readonly tempo: number;
  readonly settings: PlaySceneSettings;
  /** The play options the scene runs with: the player's, less those an LR2 GRADE course turns off. */
  readonly playOptions: PlayOptions;
  /** The course stage the play is: an EXPERT / GRADE stage, or a NONSTOP run as one stage. */
  readonly course?: PlaySceneCourse;
}

/**
 * The guide labels the Options dialog's switches show: Guide: BPM is the play option `bpmGuide` (beatoraja's BPM
 * GUIDE), Guide: STOP, SCROLL and SPEED are viewing preferences.
 */
export function resolveBPMGuideKinds(
  state: Pick<PlayerGUIState, 'bpmGuide' | 'guideStop' | 'guideScroll' | 'guideSpeed'>,
): { bpm: boolean; stop: boolean; scroll: boolean; speed: boolean } {
  return { bpm: state.bpmGuide, stop: state.guideStop, scroll: state.guideScroll, speed: state.guideSpeed };
}

/** The course the play is a stage of: an EXPERT / GRADE stage, or a NONSTOP run as one stage. */
function resolveSceneCourse(
  courseStage: CourseStagePlay | undefined,
  nonstop: NonstopPlay | undefined,
): PlaySceneCourse | undefined {
  if (nonstop !== undefined)
    return {
      stage: resolveCourseStageSettings(nonstop.course.definition),
      view: resolveCourseView(nonstop.course, 0),
    };
  if (courseStage === undefined) return undefined;
  const { course: stage, courseInfo: view } = courseStage;
  return { stage, ...(view !== undefined ? { view } : {}) };
}

/**
 * The settings a play is made with: the Options dialog's picks and the play options in force, the lane options limited to
 * what a course allows, a replay's recorded setup in place of the player's, and the tempo chosen.
 */
export function resolvePlaySceneOptions(input: PlaySceneOptionsInput): PlaySceneOptions {
  const { guiState, replay, courseStage, nonstop } = input;
  const courseDefinition = nonstop?.course.definition ?? courseStage?.definition;
  const scenePlayOptions =
    courseDefinition === undefined
      ? input.playOptions
      : resolveLR2GradeCoursePlaySettings(courseDefinition, input.playOptions);
  const playOptions = replay?.play.options
    ? resolvePlayOptions({ ...scenePlayOptions, ...replay.play.options })
    : scenePlayOptions;
  const autoPlay = input.autoPlay ?? guiState.autoPlay;
  // A course limits the lane options (both sides and DP FLIP) to what its constraint allows (`grade` none,
  // `grade_mirror` MIRROR, ...), a NONSTOP course's stitched play included, and an LR2 GRADE course also turns off
  // what LR2 turns off when one starts (EASY gauge, HIDDEN / SUDDEN, auto scratch, FLIP, the tempo; the BATTLE modes,
  // EXTRA MODE and the mania options with the play options above).
  const picked = {
    random1P: guiState.random1P,
    random2P: guiState.random2P,
    lr2RandomScratch1P: playOptions.lr2RandomScratch1P,
    lr2RandomScratch2P: playOptions.lr2RandomScratch2P,
    dpFlip: guiState.dpFlip,
    gauge: guiState.gauge,
    hiddenSudden1P: playOptions.hiddenSudden1P,
    hiddenSudden2P: playOptions.hiddenSudden2P,
    autoScratch1P: guiState.autoScratch1P,
    autoScratch2P: guiState.autoScratch2P,
    tempo:
      replay !== undefined && guiState.replayView.tempo
        ? (replay.play.tempo ?? 1)
        : tempoFromPercent(guiState.tempoEnabled ? guiState.tempoPercent : 0),
  };
  const lanes =
    input.activeCourse !== undefined && courseStage !== undefined
      ? input.activeCourse.run.playSettings(picked)
      : nonstop !== undefined
        ? resolveCourseStagePlaySettings(nonstop.course.definition, picked)
        : picked;
  const tempo = lanes.tempo;
  const settings = withoutUndefined<DecidedSettings>({
    fixedArrangement: input.fixedArrangement,
    // The replay-relevant options (auto play / random / DP flip / auto scratch / gauge / judge) read from
    // `guiState` — the Options dialog's "Play options" folder and the LR2 select panel two-way sync into it, and it
    // is the surface that exists on every family (default / beatoraja selects have no LR2 PLAY OPTION panel).
    autoPlay,
    autoPauseOnBlur: guiState.autoPauseOnBlur,
    // The remembered hi-speed (two-way synced with the LR2 select panel's HS); in-play changes come back to be
    // remembered for the next play.
    initialHiSpeed: guiState.hiSpeed,
    bga: playOptions.bga,
    bgaSize: playOptions.bgaSize,
    scoreGraph: playOptions.scoreGraph,
    hsFix: playOptions.classicHiSpeed || playOptions.normalHiSpeedLevel > 0 ? ('OFF' as const) : playOptions.hsFix,
    bpmGuide: playOptions.bpmGuide,
    judgeTimingAutoAdjust: playOptions.judgeTimingAutoAdjust,
    classicHiSpeed: playOptions.classicHiSpeed,
    visualConstant: playOptions.visualConstant,
    noteDurationMs: playOptions.noteDurationMs,
    lift1P: playOptions.lift1P,
    lift2P: playOptions.lift2P,
    liftOn1P: playOptions.liftOn1P,
    liftOn2P: playOptions.liftOn2P,

    constantFadeMs: playOptions.constantFadeMs,
    judgeTimingMs: playOptions.judgeTimingMs,
    normalHiSpeedLevel: playOptions.normalHiSpeedLevel,
    floatingHiSpeed: playOptions.floatingHiSpeed,
    fixedDisplayArea: playOptions.fixedDisplayArea,
    hRandomThresholdBPM: playOptions.hRandomThresholdBPM,
    randomSeed1P: playOptions.randomSeed1P,
    randomSeed2P: playOptions.randomSeed2P,
    randomFixedLane1P: playOptions.randomFixedLane1P,
    randomFixedLane2P: playOptions.randomFixedLane2P,
    lr2RandomScratch1P: lanes.lr2RandomScratch1P,
    lr2RandomScratch2P: lanes.lr2RandomScratch2P,
    judgeAlgorithm: replay?.play.judgeAlgorithm ?? playOptions.judgeAlgorithm,
    longNoteModifier: playOptions.longNoteModifier,
    longNoteOverride:
      courseDefinition === undefined
        ? playOptions.longNoteOverride
        : resolveCourseLongNoteOverride(courseDefinition.constraints, playOptions.longNoteOverride),
    mineModifier: playOptions.mineModifier,
    crazyJudge: playOptions.crazyJudge,
    crazyHellJudge: playOptions.crazyHellJudge,
    crazyAddMine: playOptions.crazyAddMine,
    crazyNotes: playOptions.crazyNotes,
    scrollModifier: playOptions.scrollModifier,
    scrollSection: playOptions.scrollSection,
    scrollRate: playOptions.scrollRate,
    longNoteRate: playOptions.longNoteRate,
    sevenToNinePattern: playOptions.sevenToNinePattern,
    sevenToNineType: playOptions.sevenToNineType,
    battleMode: playOptions.battleMode,
    dBattleScratch: playOptions.dBattleScratch,
    lr2ExtraMode: playOptions.lr2ExtraMode,
    lr2ExtraLevel: playOptions.lr2ExtraLevel,
    extraNoteDepth: playOptions.extraNoteDepth,
    extraNoteScratch: playOptions.extraNoteScratch,
    gaugeAutoShift: playOptions.gaugeAutoShift,
    bmsonTotalMode: playOptions.bmsonTotalMode,
    openingMeasure: playOptions.openingMeasure,
    bottomShiftableGauge: playOptions.bottomShiftableGauge,
    hiddenSudden1P: lanes.hiddenSudden1P,
    hiddenSudden2P: lanes.hiddenSudden2P,
    shutter: playOptions.shutter,
    laneCover: playOptions.laneCover,
    // Replay playback restores the RECORDED play setup: the log's auto-scratch / gauge / judge ruleset govern
    // judging and the gauge readout, and the lane transforms stay off because the view re-applies the recorded
    // arrangement directly (see `PlaySceneOptions.replay`).
    autoScratch1P: replay !== undefined ? (replay.play.autoScratch1P ?? replay.play.autoScratch) : lanes.autoScratch1P,
    autoScratch2P: replay !== undefined ? (replay.play.autoScratch2P ?? replay.play.autoScratch) : lanes.autoScratch2P,
    // ANY KEY is the PC edition's assist, offered with the `dx` judge rules only (#751).
    anyKey: replay !== undefined ? replay.play.anyKey === true : guiState.anyKey && guiState.judgeRuleset === 'dx',
    // The player's own keys; a replay plays its recorded lanes, which no key reaches.
    laneKeys: guiState.laneKeys,
    playSide: guiState.playSide,
    controlKeys: guiState.controlKeys,
    actionKeys: guiState.actionKeys,
    builtInControlScheme: guiState.builtInControlScheme,
    dpFlip: replay !== undefined ? false : lanes.dpFlip,
    random1P: replay !== undefined ? ('OFF' as const) : lanes.random1P,
    random2P: replay !== undefined ? ('OFF' as const) : lanes.random2P,
    gauge: replay !== undefined ? replay.play.gauge : lanes.gauge,
    hiSpeedLocked: courseStage?.hiSpeedLocked,
    nonstop: nonstop?.prepared.stitched.map,
    // A replay plays at the tempo its log recorded (the scene reads it from `replay`); the pitch setting applies to
    // the song tempo and NONSTOP FIT stages alike.
    tempo,
    tempoPitchMode: guiState.tempoPitchMode,
    tempoStretchAlgorithm: guiState.tempoStretchAlgorithm,
    judgeRuleset: replay === undefined ? guiState.judgeRuleset : undefined,
    chartSHA256: input.chartHashes?.sha256,
    chartMD5: input.chartHashes?.md5,
    replayRecorder: input.replayRecorder,
    // The controllers' own names go in the replay only when the player opted in (latched at song start).
    replayDeviceNames: guiState.replayDeviceNames ? true : undefined,
    // What the replay shows of the recorded view (the Options dialog's "Replay / ghost" toggles, latched at song start).
    replayView: { ...guiState.replayView },
    audioVolumes: { key: guiState.keyVolume / 100, bgm: guiState.bgmVolume / 100 },
    loudnessNormalization: guiState.loudnessNormalization ? true : undefined,
    audioOutputBuffer: guiState.outputBuffer,
    outputLatencyCompensation: guiState.outputLatencyCompensation,
    loudnessOffsetDb:
      guiState.loudnessNormalization && guiState.loudnessOffsetDb !== 0 ? guiState.loudnessOffsetDb : undefined,
    audioCompressorParams: input.audioCompressorParams,
    audioCompressor: guiState.compressor,
    audioCompressorMode: input.audioCompressorMode,
    audioCompressorEngine: guiState.compressorEngine,
    audioCompressorStages: {
      key: guiState.compressorKey,
      bgm: guiState.compressorBGM,
      master: guiState.compressorMaster,
    },
    bgaTranscodeMaxLongEdgePx: guiState.bgaResizeMaxEdgePx > 0 ? guiState.bgaResizeMaxEdgePx : undefined,
    bgaTranscodeUseWebCodecs: guiState.bgaUseWebCodecs,
    bgaTranscodeQuality: guiState.bgaTranscodeQuality,
    showInvisibleNotes: guiState.showInvisibleNotes,
    bpmGuideKinds: resolveBPMGuideKinds({ ...guiState, bpmGuide: playOptions.bpmGuide }),
  });
  const course = resolveSceneCourse(courseStage, nonstop);
  return {
    autoPlay,
    tempo,
    settings,
    playOptions: scenePlayOptions,
    ...(course !== undefined ? { course } : {}),
  };
}
