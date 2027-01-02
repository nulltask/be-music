// The state a visit starts with: the player's stored settings (`option-settings.ts`) over the defaults, and the URL's
// compressor flag.

import { parseCompressorMode, type CompressorMode } from '@be-music/player-browser/audio';
import { DEFAULT_PLAY_TEMPO_SETTINGS } from '../play-tempo-settings.ts';
import { parseRecordingFormatKey, recordingFormatKey } from '../recording-format-choice.ts';
import { DEFAULT_RENDER_RESOLUTION, nearestRenderResolution, renderResolutionSteps } from '../render-resolution.ts';
import { parseStoredReplayView } from '../replay-view-settings.ts';
import { overlayOptionSettings, type OptionSettings } from '../option-settings.ts';
import type { PlayerStorage } from '../player-storage.ts';
import type { PlayerGUIState } from '../types.ts';
import { optionDefault } from '../option-defaults.ts';
import { resolveDefaultSkinEffects, type DeviceSignals } from '../device-profile.ts';

/** Where the settings are kept: `localStorage`, or a stand-in. */
export type SettingStorage = Pick<PlayerStorage, 'getItem' | 'setItem'>;

/** `localStorage`, or `undefined` where there is none or it is blocked. */
export function defaultSettingStorage(): SettingStorage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

/** What {@link createPlayerGUIState} reads besides the stored settings: the device, and the Options dialog's buttons. */
export interface PlayerGUIStateInputs {
  /** The settings the page starts from (`readPageOptionSettings`). */
  readonly settings: Partial<OptionSettings>;
  /** The device, for the skin effect level it starts with. */
  readonly signals: DeviceSignals;
  /** The display's pixel ratio, for the render resolutions offered. */
  readonly devicePixelRatio: number;
  /** The built-in skin to start with for the stored id (`undefined` when none is). */
  readonly builtInSkinId: (stored: string | undefined) => string;
  /** The Options dialog's buttons. */
  readonly actions: Pick<PlayerGUIState, 'openFolder' | 'openFiles' | 'screenshot'>;
}

/**
 * The state the Options dialog's controllers read and write, as a visit starts: the stored settings over the defaults.
 */
export function createPlayerGUIState(inputs: PlayerGUIStateInputs): PlayerGUIState {
  const { settings } = inputs;
  const state: PlayerGUIState = {
    autoPlay: optionDefault('autoPlay'),
    autoPauseOnBlur: optionDefault('autoPauseOnBlur'),
    showFPS: optionDefault('showFPS'),
    showAllOptions: false,
    // Compressor stack ON by default — without it, multiple simultaneous `#WAV` samples sum past full scale and
    // digital- clip at the destination. The `MIXER_HEADROOM_GAIN_LINEAR` attenuation in `audio-bus.ts` buys a little
    // headroom but the master limiter is what reliably prevents audible clipping on dense charts. Power users wanting
    // an unprocessed signal path can still flip it via `?compressor=off` or the GUI.
    masterVolume: optionDefault('masterVolume'),
    muted: optionDefault('muted'),
    keyVolume: optionDefault('keyVolume'),
    bgmVolume: optionDefault('bgmVolume'),
    playInSilentMode: optionDefault('playInSilentMode'),
    // Loudness normalization is off until the Options dialog turns it on, so a play loads and sounds as before.
    loudnessNormalization: optionDefault('loudnessNormalization'),
    // With normalization on, the target stays at −18 LUFS until the Options dialog moves it.
    loudnessOffsetDb: optionDefault('loudnessOffsetDb'),
    // A play renders through the standard buffer until the Options dialog picks the small one.
    outputBuffer: optionDefault('outputBuffer'),
    // The clocks follow the sound the speakers play unless the Options dialog turns it off.
    outputLatencyCompensation: optionDefault('outputLatencyCompensation'),
    compressor: optionDefault('compressorEnabled'),
    compressorEngine: optionDefault('compressorEngine'),
    compressorKey: optionDefault('compressorKey'),
    compressorBGM: optionDefault('compressorBGM'),
    compressorMaster: optionDefault('compressorMaster'),
    // BGA resize is OFF by default — original-resolution transcode is the safe choice for visual parity. Power users
    // hitting long encode times on HD BGA can pick a pixel cap from the GUI dropdown without rebuilding. `0` means
    // "preserve resolution"; any positive integer activates the resize path with that long-edge cap.
    bgaResizeMaxEdgePx: optionDefault('bgaResizeMaxEdgePx'),
    // WebCodecs encode defaults ON when the browser exposes `VideoEncoder` — typically a 5-20× encode-side speedup
    // over the single-threaded wasm libx264 fallback, and the runtime silently falls back to ffmpeg if the encoder
    // rejects the configured codec parameters or any step throws. Browsers without `VideoEncoder` (Safari < 17, older
    // Firefox) keep the toggle disabled in the GUI and the seed stays `false`.
    bgaUseWebCodecs: typeof globalThis !== 'undefined' && 'VideoEncoder' in globalThis,
    bgaTranscodeQuality: optionDefault('bgaTranscodeQuality'),
    // Debug overlay for invisible / keysound notes — off by default. Power users investigating chart authoring (or
    // diagnosing missing keysound triggers) flip it on; the regular gameplay surface stays clean otherwise.
    showInvisibleNotes: optionDefault('showInvisibleNotes'),
    // The guide labels besides BPM (the play option `bpmGuide`) are opt-in.
    guideStop: optionDefault('guideStop'),
    guideScroll: optionDefault('guideScroll'),
    guideSpeed: optionDefault('guideSpeed'),
    // No ghost unless the player asks for one; when they do, it shows as a second playfield unless they pick another mode.
    ghost: optionDefault('ghost'),
    ghostMode: optionDefault('ghostMode'),
    // Play-history auto-save defaults OFF, so plays don't pile up downloaded files. Users who want every play's
    // replay (`*.bmplay.json`) preserved turn it on from the Options dialog checkbox; it then downloads when the result
    // scene mounts.
    autoSaveReplay: optionDefault('autoSaveReplay'),
    // A replay records only coarse device classes unless the player opts in to the controllers' own names.
    replayDeviceNames: optionDefault('replayDeviceNames'),
    // Bemuse server songs play at the volume Bemuse plays them at, unless the player turns it off.
    bemuseReplayGain: optionDefault('bemuseReplayGain'),
    // Every replay slot saves by itself until the player picks otherwise (`DEFAULT_REPLAY_AUTO_SAVE_RULES`): the best EX
    // score, the best lamp, the fewest BP and the latest play.
    replaySlotAutoSave1: optionDefault('replaySlotAutoSave1'),
    replaySlotAutoSave2: optionDefault('replaySlotAutoSave2'),
    replaySlotAutoSave3: optionDefault('replaySlotAutoSave3'),
    replaySlotAutoSave4: optionDefault('replaySlotAutoSave4'),
    courseAutoAdvance: optionDefault('courseAutoAdvance'),
    nonstopPlacement: optionDefault('nonstopPlacement'),
    // The play tempo, its pitch handling and the keep-pitch stretcher.
    ...DEFAULT_PLAY_TEMPO_SETTINGS,
    // What a replay reproduces of the recorded view.
    replayView: parseStoredReplayView(undefined),
    // Scoreboard submission is opt-in: a play is only sent once the player turns it on.
    submitToScoreboard: optionDefault('submitToScoreboard'),
    // Once on, a play is sent when it improves the player's EX-SCORE on the chart (its first play always).
    scoreboardSubmitRule: optionDefault('scoreboardSubmitRule'),
    // Play options (playMode / chartOptions / assists / judge / gauge equivalents). Two-way synced with the LR2
    // select scene's PLAY OPTION panel where a counterpart exists; latched at song start and disabled during a
    // play. The judge ruleset has no in-skin counterpart — the Options dialog is its only surface.
    judgeRuleset: optionDefault('judgeRuleset'),
    gauge: optionDefault('gauge'),
    random1P: optionDefault('random1P'),
    hRandomThresholdBPM: optionDefault('hRandomThresholdBPM'),
    randomSeed1P: optionDefault('randomSeed1P'),
    randomSeed2P: optionDefault('randomSeed2P'),
    randomFixedLane1P: optionDefault('randomFixedLane1P'),
    randomFixedLane2P: optionDefault('randomFixedLane2P'),
    lr2RandomScratch1P: optionDefault('lr2RandomScratch1P'),
    lr2RandomScratch2P: optionDefault('lr2RandomScratch2P'),
    random2P: optionDefault('random2P'),
    dpFlip: optionDefault('dpFlip'),
    bpmGuide: optionDefault('bpmGuide'),
    bpmChangeWarning: optionDefault('bpmChangeWarning'),
    guideSE: optionDefault('guideSE'),
    windowHold: optionDefault('windowHold'),
    judgeCounts: optionDefault('judgeCounts'),
    judgeDetailSplit: optionDefault('judgeDetailSplit'),
    judgeDetail: optionDefault('judgeDetail'),
    judgeTargetDiff: optionDefault('judgeTargetDiff'),
    scoreTargetRate: optionDefault('scoreTargetRate'),
    judgePosition: optionDefault('judgePosition'),
    judgeDisplay: optionDefault('judgeDisplay'),
    laneBrightness: optionDefault('laneBrightness'),
    scoreTarget: optionDefault('scoreTarget'),
    markProcessedNotes: optionDefault('markProcessedNotes'),
    showJudgeArea: optionDefault('showJudgeArea'),
    lr2AddMines: optionDefault('lr2AddMines'),
    lr2AddLongNotes: optionDefault('lr2AddLongNotes'),
    lr2Loudness: optionDefault('lr2Loudness'),
    lr2AddNotes: optionDefault('lr2AddNotes'),
    lr2Gambol: optionDefault('lr2Gambol'),
    lr2SideJump: optionDefault('lr2SideJump'),
    lr2SpiralEffect: optionDefault('lr2SpiralEffect'),
    lr2Wave: optionDefault('lr2Wave'),
    lr2SinCurve: optionDefault('lr2SinCurve'),
    lr2Nabeatsu: optionDefault('lr2Nabeatsu'),
    lr2Heartbeat: optionDefault('lr2Heartbeat'),
    lr2Char: optionDefault('lr2Char'),
    lr2SuperLoop: optionDefault('lr2SuperLoop'),
    lr2Tornado: optionDefault('lr2Tornado'),
    lr2Earthquake: optionDefault('lr2Earthquake'),
    lr2Acceleration: optionDefault('lr2Acceleration'),
    autoScratchNotes: optionDefault('autoScratchNotes'),
    playSide: optionDefault('playSide'),
    judgeTimingAutoAdjust: optionDefault('judgeTimingAutoAdjust'),
    visualConstant: optionDefault('visualConstant'),
    noteDurationMs: optionDefault('noteDurationMs'),
    lift1P: optionDefault('lift1P'),
    lift2P: optionDefault('lift2P'),
    liftOn1P: optionDefault('liftOn1P'),
    liftOn2P: optionDefault('liftOn2P'),
    constantFadeMs: optionDefault('constantFadeMs'),
    judgeTimingMs: optionDefault('judgeTimingMs'),
    normalHiSpeedLevel: optionDefault<boolean>('normalHiSpeed') ? optionDefault('normalHiSpeedLevel') : 0,
    classicHiSpeed: optionDefault('classicHiSpeed'),
    floatingHiSpeed: optionDefault('floatingHiSpeed'),
    fixedDisplayArea: optionDefault('fixedDisplayArea'),
    judgeAlgorithm: optionDefault('judgeAlgorithm'),
    longNoteModifier: optionDefault('longNoteModifier'),
    longNoteRate: optionDefault('longNoteRate'),
    longNoteOverride: optionDefault('longNoteOverride'),
    sevenToNinePattern: optionDefault('sevenToNinePattern'),
    sevenToNineType: optionDefault('sevenToNineType'),
    battleMode: optionDefault('battleMode'),
    dBattleScratch: optionDefault('dBattleScratch'),
    gauge2P: optionDefault('gauge2P'),
    mRan1P: optionDefault('mRan1P'),
    mRan2P: optionDefault('mRan2P'),
    longNoteMode: optionDefault('longNoteMode'),
    customJudge: optionDefault('customJudge'),
    practice: optionDefault('practice'),
    practiceGauge: optionDefault('practiceGauge'),
    practiceGaugeCategory: optionDefault('practiceGaugeCategory'),
    practiceStartGauge: optionDefault('practiceStartGauge'),
    practiceJudgeRank: optionDefault('practiceJudgeRank'),
    practiceTotal: optionDefault('practiceTotal'),
    practiceRestBefore: optionDefault('practiceRestBefore'),
    practiceRestAfter: optionDefault('practiceRestAfter'),
    practiceCarriedLongNotes: optionDefault('practiceCarriedLongNotes'),
    practiceTempoEnabled: optionDefault('practiceTempoEnabled'),
    practiceTempoPercent: optionDefault('practiceTempoPercent'),
    practiceTempoPitchMode: optionDefault('practiceTempoPitchMode'),
    customJudgeKeyPerfectGreat: optionDefault('customJudgeKeyPerfectGreat'),
    customJudgeKeyGreat: optionDefault('customJudgeKeyGreat'),
    customJudgeKeyGood: optionDefault('customJudgeKeyGood'),
    customJudgeScratchPerfectGreat: optionDefault('customJudgeScratchPerfectGreat'),
    customJudgeScratchGreat: optionDefault('customJudgeScratchGreat'),
    customJudgeScratchGood: optionDefault('customJudgeScratchGood'),
    customJudgeLongNoteMargin: optionDefault('customJudgeLongNoteMargin'),
    lr2ExtraMode: optionDefault('lr2ExtraMode'),
    lr2ExtraLevel: optionDefault('lr2ExtraLevel'),
    extraNoteDepth: optionDefault('extraNoteDepth'),
    extraNoteScratch: optionDefault('extraNoteScratch'),
    mineModifier: optionDefault('mineModifier'),
    crazyJudge: optionDefault('crazyJudge'),
    crazyHellJudge: optionDefault('crazyHellJudge'),
    crazyAddMine: optionDefault('crazyAddMine'),
    crazyNotes: optionDefault('crazyNotes'),
    scrollModifier: optionDefault('scrollModifier'),
    scrollSection: optionDefault('scrollSection'),
    scrollRate: optionDefault('scrollRate'),
    gaugeAutoShift: optionDefault('gaugeAutoShift'),
    bmsonTotalMode: optionDefault('bmsonTotalMode'),
    openingMeasure: optionDefault('openingMeasure'),
    bottomShiftableGauge: optionDefault('bottomShiftableGauge'),
    autoScratch1P: optionDefault('autoScratch1P'),
    autoScratch2P: optionDefault('autoScratch2P'),
    anyKey: optionDefault('anyKey'),
    laneKeys: {},
    controlKeys: {},
    builtInControlScheme: optionDefault('builtInControlScheme'),
    actionKeys: {},
    sort: optionDefault('sort'),
    keysFilter: optionDefault('keysFilter'),
    difficultyFilter: optionDefault('difficultyFilter'),
    hiSpeed: optionDefault('hiSpeed'),
    hsFix: optionDefault('hsFix'),
    displayAreaInfo: optionDefault('displayAreaInfo'),
    bga: optionDefault('bga'),
    bgaSize: optionDefault('bgaSize'),
    scoreGraph: optionDefault('scoreGraph'),
    hiddenSudden1P: optionDefault('hiddenSudden1P'),
    hiddenSudden2P: optionDefault('hiddenSudden2P'),
    laneCover: optionDefault('laneCover'),
    shutter: optionDefault('shutter'),
    // Skin-family routing defaults to `'auto'`: beatoraja > LR2 > default, picked per-scene from what's loaded.
    // The Options dialog's "Skin family" dropdown lets users force a specific family; LR2 / beatoraja entries appear
    // in the dropdown only when their theme is loaded (see `rebuildSkinFamilyPicker` in `ui/options/skin.ts`).
    confirmDroppedSkin: optionDefault('confirmDroppedSkin'),
    skipDroppedSkin: false,
    lr2ThemeName: '',
    beatorajaSkinPaths: {},
    skinFamilyOverride: optionDefault('skinFamilyOverride'),
    builtInSkin: inputs.builtInSkinId(undefined),
    // `'reduced'` on a phone or tablet, or when the OS asks for reduced motion, else `'full'`.
    skinEffects: resolveDefaultSkinEffects(undefined, inputs.signals),
    renderResolution: DEFAULT_RENDER_RESOLUTION,
    playLayout: optionDefault('playLayout'),
    // WebGL 2 until the player picks WebGPU: on a laptop's integrated GPU the WebGPU path drew the built-in skin at
    // 1920 × 1080 well under the display's rate where WebGL 2 kept up.
    renderer: optionDefault('renderer'),
    status: 'Ready',
    openFolder: inputs.actions.openFolder,
    openFiles: inputs.actions.openFiles,
    recordingFormat: recordingFormatKey(parseRecordingFormatKey(null)),
    recordingQuality: optionDefault('recordingQuality'),
    recordGameplay: false,
    recordingResultSeconds: optionDefault('recordingResultSeconds'),
    screenshot: inputs.actions.screenshot,
  };
  overlayOptionSettings(state, settings);
  // A stored skin may not be on this page, and a stored resolution may come from another display.
  if (settings.builtInSkin !== undefined) state.builtInSkin = inputs.builtInSkinId(settings.builtInSkin);
  state.renderResolution = nearestRenderResolution(
    renderResolutionSteps(inputs.devicePixelRatio),
    state.renderResolution,
  );
  return state;
}

/** The compressor a visit starts with: its architecture, and whether it is on (the Options dialog's "Enabled"). */
export interface CompressorStart {
  readonly mode: 'split' | 'legacy';
  readonly enabled: boolean;
}

/**
 * The compressor the `?compressor=split|legacy|off` URL flag of `href` asks for. The flag goes through
 * `parseCompressorMode` (the same helper exported from `audio-bus.ts`) so the recognized values stay synced with the
 * runtime API. An unrecognized or missing flag keeps the defaults: the `'split'` architecture, compressor on (see the
 * `compressor: true` seed in {@link createPlayerGUIState} for the rationale). `split` and `legacy` are an explicit opt-in
 * to that architecture and keep it on; `off` turns it off for an unprocessed-signal A/B comparison.
 */
export function resolveCompressorMode(href: string): CompressorStart {
  const flag: CompressorMode | undefined = parseCompressorMode(new URL(href).searchParams.get('compressor'));
  if (flag === 'split' || flag === 'legacy') return { mode: flag, enabled: true };
  return { mode: 'split', enabled: flag === 'off' ? false : optionDefault('compressorEnabled') };
}

/** The `?compressor=` flag when the URL sets one. Absent, the remembered Options dialog value stays. */
export function readCompressorRequest(href: string): CompressorStart | undefined {
  const raw = new URL(href).searchParams.get('compressor');
  if (raw === null || raw.trim() === '') return undefined;
  return resolveCompressorMode(href);
}
