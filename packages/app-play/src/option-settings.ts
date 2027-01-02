import { checkExternalURL } from './services/external-url.ts';
import {
  storageKey,
  formerSharedKey,
  currentLibraryOwner,
  UNVERIFIED_OWNER,
  OPTION_SETTINGS_STORAGE_KEY,
  mayImportDeviceSources,
} from './services/library-owner.ts';
// One document for every Options dialog setting. The browser copy lives in `localStorage`. A copy on the player origin
// is addressed by a cookie the server sets, so Safari can delete this `localStorage` entry after seven days of use
// and the next visit still restores it (`option-settings-sync.ts`).

import {
  LOUDNESS_OFFSET_MAX_DB,
  type AudioOutputBuffer,
  type CompressorEngine,
  type TunableCompressor,
} from '@be-music/player-browser/audio';
import { isGaugePick, isRulesetId } from '@be-music/player-engine/ruleset';
import {
  DIFFICULTY_FILTER_CYCLE,
  SUPPORTED_KEYS_FILTERS,
  PLAY_OPTION_CHOICES,
  resolvePlayOptionValue,
  clampShutter,
  SORT_CYCLE,
  snapHiSpeed,
  clampFloatingHiSpeed,
  type BrowseSort,
  type DifficultyFilter,
  type KeysFilter,
} from '@be-music/player-scene-model';
import {
  COURSE_TABLE_URLS_STORAGE_KEY,
  REMOVED_DEFAULT_COURSE_TABLE_URLS_STORAGE_KEY,
  parseStoredCourseTableURLs,
} from './course-table-import.ts';
import { BEMUSE_SERVER_URLS_STORAGE_KEY, parseStoredBemuseServerURLs } from './bemuse-server.ts';
import {
  EXTERNAL_SOURCES_STORAGE_KEY,
  parseExternalSources,
  type ExternalSource,
} from './services/external-sources.ts';
import { parseCompressorTunings, type CompressorTuning } from './compressor-tuning.ts';
import { readDeviceSettings, readFormerSharedSettings, writeDeviceSettings } from './device-settings.ts';
import { LIBRARY_LISTS, withoutLists, withoutOptions, type LibraryList } from './option-settings-merge.ts';
import {
  clearOptionKeys,
  isFromNewerPlayer,
  LOCAL_STORAGE,
  type PlayerStorage,
  type StorageKey,
} from './player-storage.ts';
import { clampTempoPercent, parseStoredPlayTempoSettings, type PlayTempoSettings } from './play-tempo-settings.ts';
import {
  parseRecordingFormatKey,
  parseRecordingQuality,
  recordingFormatKey,
  RECORDING_RESULT_MAX_SECONDS,
} from './recording-format-choice.ts';
import type { RecordingQuality } from '@be-music/player-browser/recording';
import { parseStoredReplayView } from './replay-view-settings.ts';
import { parseStoredSkinSettings, type StoredSkinSettingValue } from './skin-settings.ts';
import { SCOREBOARD_SUBMIT_RULES } from './scoreboard-submit-rule.ts';
import { REPLAY_AUTO_SAVE_RULES, type ReplayAutoSaveRule } from './services/replay-slots.ts';
import { GHOST_MODES, GHOST_SOURCES } from './services/ghost.ts';
import { FAVORITES_STORAGE_KEY, parseStoredFavorites } from './services/favorites-storage.ts';
import type { BrowseFavorites } from '@be-music/player-scene-model';
import type { PlayerGUIState, SkinFamilyOverride } from './types.ts';
import { parseLaneKeys } from './lane-keys.ts';
import { CONTROL_SCHEMES, parseActionKeys, parseControlKeys } from './control-keys.ts';
import type { ControlActionOverrides, ControlKeyOverrides, ControlScheme } from '@be-music/player-browser/host';
import type { LaneKeyOverrides } from '@be-music/player-engine/lanes';

/** `localStorage` key of the whole Options dialog document. */
export { OPTION_SETTINGS_STORAGE_KEY };
/**
 * The stored document's revision. `0` while the shape is still being defined: it may change incompatibly without the
 * number moving. Any other stamp is unreadable. The worker copy uses the same number. A setting whose value is not one of
 * its choices is left out as a page reads it ({@link checkOptionSettings}), and keeps its default there.
 */
const DOCUMENT_VERSION = LOCAL_STORAGE[OPTION_SETTINGS_STORAGE_KEY].document.version;

type RandomMode = PlayerGUIState['random1P'];
type SkinEffects = PlayerGUIState['skinEffects'];
type PlayLayout = PlayerGUIState['playLayout'];

/** Every Options dialog value that survives a reload. Absent fields keep the visit's own default. */
export interface OptionSettings {
  autoPlay: boolean;
  autoPauseOnBlur: boolean;
  showFPS: boolean;
  showAllOptions: boolean;
  loudnessNormalization: boolean;
  loudnessOffsetDb: number;
  outputBuffer: AudioOutputBuffer;
  outputLatencyCompensation: 'auto' | 'off';
  compressor: boolean;
  compressorEngine: CompressorEngine;
  compressorKey: boolean;
  compressorBGM: boolean;
  compressorMaster: boolean;
  bgaResizeMaxEdgePx: number;
  bgaUseWebCodecs: boolean;
  bgaTranscodeQuality: RecordingQuality;
  showInvisibleNotes: boolean;
  guideStop: boolean;
  guideScroll: boolean;
  guideSpeed: boolean;
  ghost: PlayerGUIState['ghost'];
  ghostMode: PlayerGUIState['ghostMode'];
  autoSaveReplay: boolean;
  replayDeviceNames: boolean;
  bemuseReplayGain: boolean;
  replaySlotAutoSave1: ReplayAutoSaveRule;
  replaySlotAutoSave2: ReplayAutoSaveRule;
  replaySlotAutoSave3: ReplayAutoSaveRule;
  replaySlotAutoSave4: ReplayAutoSaveRule;
  courseAutoAdvance: boolean;
  nonstopPlacement: PlayerGUIState['nonstopPlacement'];
  submitToScoreboard: boolean;
  scoreboardSubmitRule: PlayerGUIState['scoreboardSubmitRule'];
  judgeRuleset: PlayerGUIState['judgeRuleset'];
  gauge: PlayerGUIState['gauge'];
  random1P: RandomMode;
  hRandomThresholdBPM: number;
  randomSeed1P: string;
  randomSeed2P: string;
  randomFixedLane1P: number;
  randomFixedLane2P: number;
  lr2RandomScratch1P: boolean;
  lr2RandomScratch2P: boolean;
  random2P: RandomMode;
  dpFlip: boolean;
  classicHiSpeed: boolean;
  floatingHiSpeed: boolean;
  fixedDisplayArea: boolean;
  normalHiSpeedLevel: number;
  judgeTimingMs: number;
  visualConstant: boolean;
  lift1P: number;
  lift2P: number;
  liftOn1P: boolean;
  liftOn2P: boolean;
  noteDurationMs: number;
  constantFadeMs: number;
  bpmGuide: boolean;
  bpmChangeWarning: boolean;
  guideSE: PlayerGUIState['guideSE'];
  windowHold: PlayerGUIState['windowHold'];
  judgeCounts: PlayerGUIState['judgeCounts'];
  judgeDetailSplit: PlayerGUIState['judgeDetailSplit'];
  judgeDetail: PlayerGUIState['judgeDetail'];
  judgeTargetDiff: PlayerGUIState['judgeTargetDiff'];
  scoreTargetRate: PlayerGUIState['scoreTargetRate'];
  judgePosition: PlayerGUIState['judgePosition'];
  judgeDisplay: PlayerGUIState['judgeDisplay'];
  laneBrightness: PlayerGUIState['laneBrightness'];
  scoreTarget: PlayerGUIState['scoreTarget'];
  markProcessedNotes: PlayerGUIState['markProcessedNotes'];
  showJudgeArea: PlayerGUIState['showJudgeArea'];
  lr2AddMines: PlayerGUIState['lr2AddMines'];
  lr2AddLongNotes: PlayerGUIState['lr2AddLongNotes'];
  lr2Loudness: PlayerGUIState['lr2Loudness'];
  lr2AddNotes: PlayerGUIState['lr2AddNotes'];
  lr2Gambol: PlayerGUIState['lr2Gambol'];
  lr2SideJump: PlayerGUIState['lr2SideJump'];
  lr2SpiralEffect: PlayerGUIState['lr2SpiralEffect'];
  lr2Wave: PlayerGUIState['lr2Wave'];
  lr2SinCurve: PlayerGUIState['lr2SinCurve'];
  lr2Nabeatsu: PlayerGUIState['lr2Nabeatsu'];
  lr2Heartbeat: PlayerGUIState['lr2Heartbeat'];
  lr2Char: PlayerGUIState['lr2Char'];
  lr2SuperLoop: PlayerGUIState['lr2SuperLoop'];
  lr2Tornado: PlayerGUIState['lr2Tornado'];
  lr2Earthquake: PlayerGUIState['lr2Earthquake'];
  lr2Acceleration: PlayerGUIState['lr2Acceleration'];
  autoScratchNotes: PlayerGUIState['autoScratchNotes'];
  playSide: PlayerGUIState['playSide'];
  judgeTimingAutoAdjust: PlayerGUIState['judgeTimingAutoAdjust'];
  judgeAlgorithm: PlayerGUIState['judgeAlgorithm'];
  longNoteModifier: PlayerGUIState['longNoteModifier'];
  longNoteRate: number;
  longNoteOverride: PlayerGUIState['longNoteOverride'];
  extraNoteDepth: number;
  extraNoteScratch: boolean;
  sevenToNinePattern: PlayerGUIState['sevenToNinePattern'];
  sevenToNineType: PlayerGUIState['sevenToNineType'];
  battleMode: PlayerGUIState['battleMode'];
  dBattleScratch: boolean;
  gauge2P: PlayerGUIState['gauge2P'];
  mRan1P: boolean;
  mRan2P: boolean;
  longNoteMode: PlayerGUIState['longNoteMode'];
  customJudge: boolean;
  practice: boolean;
  practiceGauge: PlayerGUIState['practiceGauge'];
  practiceGaugeCategory: PlayerGUIState['practiceGaugeCategory'];
  practiceStartGauge: number;
  practiceJudgeRank: number;
  practiceTotal: number;
  practiceRestBefore: number;
  practiceRestAfter: number;
  practiceCarriedLongNotes: boolean;
  practiceTempoEnabled: boolean;
  practiceTempoPercent: number;
  practiceTempoPitchMode: PlayTempoSettings['tempoPitchMode'];
  customJudgeKeyPerfectGreat: number;
  customJudgeKeyGreat: number;
  customJudgeKeyGood: number;
  customJudgeScratchPerfectGreat: number;
  customJudgeScratchGreat: number;
  customJudgeScratchGood: number;
  customJudgeLongNoteMargin: number;
  lr2ExtraMode: boolean;
  lr2ExtraLevel: PlayerGUIState['lr2ExtraLevel'];
  mineModifier: PlayerGUIState['mineModifier'];
  crazyJudge: PlayerGUIState['crazyJudge'];
  crazyHellJudge: boolean;
  crazyAddMine: boolean;
  crazyNotes: PlayerGUIState['crazyNotes'];
  scrollModifier: PlayerGUIState['scrollModifier'];
  scrollSection: number;
  scrollRate: number;
  gaugeAutoShift: PlayerGUIState['gaugeAutoShift'];
  bottomShiftableGauge: PlayerGUIState['bottomShiftableGauge'];
  bmsonTotalMode: PlayerGUIState['bmsonTotalMode'];
  openingMeasure: PlayerGUIState['openingMeasure'];
  autoScratch1P: boolean;
  autoScratch2P: boolean;
  anyKey: boolean;
  laneKeys: LaneKeyOverrides;
  controlKeys: ControlKeyOverrides;
  builtInControlScheme: ControlScheme;
  actionKeys: ControlActionOverrides;
  sort: BrowseSort;
  keysFilter: KeysFilter;
  difficultyFilter: DifficultyFilter;
  confirmDroppedSkin: boolean;
  skipDroppedSkin: boolean;
  skinFamilyOverride: SkinFamilyOverride;
  lr2ThemeName: string;
  beatorajaSkinPaths: Record<string, string>;
  masterVolume: number;
  muted: boolean;
  keyVolume: number;
  bgmVolume: number;
  playInSilentMode: boolean;
  tempoEnabled: boolean;
  tempoPercent: number;
  tempoPitchMode: PlayTempoSettings['tempoPitchMode'];
  tempoStretchAlgorithm: PlayTempoSettings['tempoStretchAlgorithm'];
  replayView: PlayerGUIState['replayView'];
  hiSpeed: number;
  hsFix: PlayerGUIState['hsFix'];
  displayAreaInfo: PlayerGUIState['displayAreaInfo'];
  bga: PlayerGUIState['bga'];
  bgaSize: PlayerGUIState['bgaSize'];
  scoreGraph: boolean;
  hiddenSudden1P: PlayerGUIState['hiddenSudden1P'];
  hiddenSudden2P: PlayerGUIState['hiddenSudden2P'];
  laneCover: PlayerGUIState['laneCover'];
  shutter: PlayerGUIState['shutter'];
  builtInSkin: string;
  skinEffects: SkinEffects;
  renderResolution: number;
  playLayout: PlayLayout;
  renderer: PlayerGUIState['renderer'];
  recordingFormat: string;
  recordGameplay: boolean;
  recordingResultSeconds: number;
  recordingQuality: RecordingQuality;
  workerCount: number;
  compressorTuning: Record<TunableCompressor, CompressorTuning>;
  skinSettings: Record<string, Record<string, StoredSkinSettingValue>>;
  courseTableURLs: string[];
  /** The well-known difficulty tables the player removed, so that removing the last table leaves the list empty. */
  removedDefaultCourseTableURLs: string[];
  /** The registered Bemuse music servers (Options → Library & records), as index URLs. */
  bemuseServerURLs: string[];
  /** The registered external catalogs and manifests (Options → Library & records). */
  externalSources: ExternalSource[];
  /** Registered external sources kept out of the everyday library. */
  folderOnlySourceURLs?: string[];
  /** The favourites marked on the select screen, by chart id: the player's own marks, synced with the settings. */
  favorites: BrowseFavorites;
}

/**
 * Settings as they are stored, before {@link checkOptionSettings}. A newer version may have written them, with options
 * and choices that this one does not know, so whatever stores, merges or sends a document keeps every entry it finds:
 * leaving one out here takes it from the player's other devices.
 */
export type RawOptionSettings = Partial<Record<keyof OptionSettings, unknown>>;

/** The document in `localStorage` and on the player origin. `settings` holds only the fields that were saved. */
export interface OptionSettingsDocument {
  version: 0;
  updatedAt: number;
  settings: RawOptionSettings;
  /** Reset barrier kept remotely without retaining any settings values. */
  deleted?: true;
}

type StorageLike = Pick<PlayerStorage, 'getItem' | 'setItem'>;

const SKIN_FAMILIES: readonly SkinFamilyOverride[] = ['auto', 'default', 'lr2', 'beatoraja'];
const SKIN_EFFECTS: readonly SkinEffects[] = ['full', 'reduced', 'off'];
const PLAY_LAYOUTS: readonly PlayLayout[] = ['auto', 'standard', 'touch'];
const RENDERERS: readonly PlayerGUIState['renderer'][] = ['webgl', 'webgpu'];

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

function booleanOf(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function percentOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : undefined;
}

function assign<K extends keyof OptionSettings>(
  settings: Partial<OptionSettings>,
  key: K,
  value: OptionSettings[K] | undefined,
): void {
  if (value !== undefined) settings[key] = value;
}

/** Reads a stored document. An unknown version or unreadable text yields nothing. */
export function parseOptionSettingsDocument(raw: string | null | undefined): OptionSettingsDocument | undefined {
  if (!raw) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  return optionSettingsDocument(parsed);
}

/** The same check for a response body. */
export function optionSettingsDocument(value: unknown): OptionSettingsDocument | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { version, updatedAt, settings } = value as { version?: unknown; updatedAt?: unknown; settings?: unknown };
  if (version !== DOCUMENT_VERSION || typeof updatedAt !== 'number' || !Number.isFinite(updatedAt) || updatedAt < 0)
    return undefined;
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) return undefined;
  if ((value as { deleted?: unknown }).deleted === true)
    return { version: DOCUMENT_VERSION, updatedAt, settings: {}, deleted: true };
  return { version: DOCUMENT_VERSION, updatedAt, settings: settings as RawOptionSettings };
}

/** Picks the app, audio, guide, replay and Scoreboard settings. */
function pickAppSettings(raw: RawOptionSettings, settings: Partial<OptionSettings>): void {
  assign(settings, 'autoPlay', booleanOf(raw.autoPlay));
  assign(settings, 'recordGameplay', booleanOf(raw.recordGameplay));
  if (
    typeof raw.recordingResultSeconds === 'number' &&
    Number.isInteger(raw.recordingResultSeconds) &&
    raw.recordingResultSeconds >= 0 &&
    raw.recordingResultSeconds <= RECORDING_RESULT_MAX_SECONDS
  ) {
    settings.recordingResultSeconds = raw.recordingResultSeconds;
  }
  assign(settings, 'autoPauseOnBlur', booleanOf(raw.autoPauseOnBlur));
  assign(settings, 'showFPS', booleanOf(raw.showFPS));
  assign(settings, 'showAllOptions', booleanOf(raw.showAllOptions));
  assign(settings, 'loudnessNormalization', booleanOf(raw.loudnessNormalization));
  assign(settings, 'outputBuffer', oneOf(raw.outputBuffer, ['standard', 'small'] as const));
  assign(settings, 'outputLatencyCompensation', oneOf(raw.outputLatencyCompensation, ['auto', 'off'] as const));
  if (
    typeof raw.loudnessOffsetDb === 'number' &&
    Number.isFinite(raw.loudnessOffsetDb) &&
    Math.abs(raw.loudnessOffsetDb) <= LOUDNESS_OFFSET_MAX_DB
  ) {
    settings.loudnessOffsetDb = raw.loudnessOffsetDb;
  }
  assign(settings, 'compressor', booleanOf(raw.compressor));
  assign(settings, 'compressorEngine', oneOf(raw.compressorEngine, ['low-latency', 'native'] as const));
  assign(settings, 'compressorKey', booleanOf(raw.compressorKey));
  assign(settings, 'compressorBGM', booleanOf(raw.compressorBGM));
  assign(settings, 'compressorMaster', booleanOf(raw.compressorMaster));
  assign(settings, 'showInvisibleNotes', booleanOf(raw.showInvisibleNotes));
  if (
    typeof raw.bgaTranscodeQuality === 'string' &&
    parseRecordingQuality(raw.bgaTranscodeQuality) === raw.bgaTranscodeQuality
  )
    settings.bgaTranscodeQuality = raw.bgaTranscodeQuality;
  assign(settings, 'guideStop', booleanOf(raw.guideStop));
  assign(settings, 'guideScroll', booleanOf(raw.guideScroll));
  assign(settings, 'guideSpeed', booleanOf(raw.guideSpeed));
  assign(settings, 'autoSaveReplay', booleanOf(raw.autoSaveReplay));
  assign(settings, 'replayDeviceNames', booleanOf(raw.replayDeviceNames));
  assign(settings, 'bemuseReplayGain', booleanOf(raw.bemuseReplayGain));
  assign(settings, 'replaySlotAutoSave1', oneOf(raw.replaySlotAutoSave1, REPLAY_AUTO_SAVE_RULES));
  assign(settings, 'replaySlotAutoSave2', oneOf(raw.replaySlotAutoSave2, REPLAY_AUTO_SAVE_RULES));
  assign(settings, 'replaySlotAutoSave3', oneOf(raw.replaySlotAutoSave3, REPLAY_AUTO_SAVE_RULES));
  assign(settings, 'replaySlotAutoSave4', oneOf(raw.replaySlotAutoSave4, REPLAY_AUTO_SAVE_RULES));
  assign(settings, 'courseAutoAdvance', booleanOf(raw.courseAutoAdvance));
  assign(settings, 'submitToScoreboard', booleanOf(raw.submitToScoreboard));
  assign(settings, 'scoreboardSubmitRule', oneOf(raw.scoreboardSubmitRule, SCOREBOARD_SUBMIT_RULES));
  assign(settings, 'dpFlip', booleanOf(raw.dpFlip));
  assign(settings, 'bpmGuide', booleanOf(raw.bpmGuide));
  assign(settings, 'bpmChangeWarning', booleanOf(raw.bpmChangeWarning));
}

/** Picks the play options: judge display, LR2 modifiers, gauges, practice and custom judge windows. */
function pickPlayOptionSettings(raw: RawOptionSettings, settings: Partial<OptionSettings>): void {
  assign(settings, 'guideSE', resolvePlayOptionValue('guideSE', raw.guideSE));
  assign(settings, 'windowHold', resolvePlayOptionValue('windowHold', raw.windowHold));
  assign(settings, 'judgeCounts', resolvePlayOptionValue('judgeCounts', raw.judgeCounts));
  assign(settings, 'judgeDetailSplit', resolvePlayOptionValue('judgeDetailSplit', raw.judgeDetailSplit));
  assign(settings, 'judgeDetail', resolvePlayOptionValue('judgeDetail', raw.judgeDetail));
  assign(settings, 'judgeTargetDiff', resolvePlayOptionValue('judgeTargetDiff', raw.judgeTargetDiff));
  assign(settings, 'scoreTargetRate', resolvePlayOptionValue('scoreTargetRate', raw.scoreTargetRate));
  assign(settings, 'judgePosition', resolvePlayOptionValue('judgePosition', raw.judgePosition));
  assign(settings, 'judgeDisplay', resolvePlayOptionValue('judgeDisplay', raw.judgeDisplay));
  assign(settings, 'laneBrightness', resolvePlayOptionValue('laneBrightness', raw.laneBrightness));
  assign(settings, 'scoreTarget', resolvePlayOptionValue('scoreTarget', raw.scoreTarget));
  assign(settings, 'markProcessedNotes', resolvePlayOptionValue('markProcessedNotes', raw.markProcessedNotes));
  assign(settings, 'showJudgeArea', resolvePlayOptionValue('showJudgeArea', raw.showJudgeArea));
  assign(settings, 'lr2AddMines', resolvePlayOptionValue('lr2AddMines', raw.lr2AddMines));
  assign(settings, 'lr2AddLongNotes', resolvePlayOptionValue('lr2AddLongNotes', raw.lr2AddLongNotes));
  assign(settings, 'lr2Loudness', resolvePlayOptionValue('lr2Loudness', raw.lr2Loudness));
  assign(settings, 'lr2AddNotes', resolvePlayOptionValue('lr2AddNotes', raw.lr2AddNotes));
  assign(settings, 'lr2Gambol', resolvePlayOptionValue('lr2Gambol', raw.lr2Gambol));
  assign(settings, 'lr2SideJump', resolvePlayOptionValue('lr2SideJump', raw.lr2SideJump));
  assign(settings, 'lr2SpiralEffect', resolvePlayOptionValue('lr2SpiralEffect', raw.lr2SpiralEffect));
  assign(settings, 'lr2Wave', resolvePlayOptionValue('lr2Wave', raw.lr2Wave));
  assign(settings, 'lr2SinCurve', resolvePlayOptionValue('lr2SinCurve', raw.lr2SinCurve));
  assign(settings, 'lr2Nabeatsu', resolvePlayOptionValue('lr2Nabeatsu', raw.lr2Nabeatsu));
  assign(settings, 'lr2Heartbeat', resolvePlayOptionValue('lr2Heartbeat', raw.lr2Heartbeat));
  assign(settings, 'lr2Char', resolvePlayOptionValue('lr2Char', raw.lr2Char));
  assign(settings, 'lr2SuperLoop', resolvePlayOptionValue('lr2SuperLoop', raw.lr2SuperLoop));
  assign(settings, 'lr2Tornado', resolvePlayOptionValue('lr2Tornado', raw.lr2Tornado));
  assign(settings, 'lr2Earthquake', resolvePlayOptionValue('lr2Earthquake', raw.lr2Earthquake));
  assign(settings, 'lr2Acceleration', resolvePlayOptionValue('lr2Acceleration', raw.lr2Acceleration));
  assign(settings, 'autoScratchNotes', resolvePlayOptionValue('autoScratchNotes', raw.autoScratchNotes));
  assign(settings, 'playSide', resolvePlayOptionValue('playSide', raw.playSide));
  assign(settings, 'judgeTimingAutoAdjust', resolvePlayOptionValue('judgeTimingAutoAdjust', raw.judgeTimingAutoAdjust));
  assign(settings, 'visualConstant', booleanOf(raw.visualConstant));
  assign(settings, 'lift1P', resolvePlayOptionValue('lift1P', raw.lift1P));
  assign(settings, 'lift2P', resolvePlayOptionValue('lift2P', raw.lift2P));
  assign(settings, 'liftOn1P', resolvePlayOptionValue('liftOn1P', raw.liftOn1P));
  assign(settings, 'liftOn2P', resolvePlayOptionValue('liftOn2P', raw.liftOn2P));
  assign(settings, 'noteDurationMs', resolvePlayOptionValue('noteDurationMs', raw.noteDurationMs));
  assign(settings, 'constantFadeMs', resolvePlayOptionValue('constantFadeMs', raw.constantFadeMs));
  assign(settings, 'judgeTimingMs', resolvePlayOptionValue('judgeTimingMs', raw.judgeTimingMs));
  assign(settings, 'normalHiSpeedLevel', resolvePlayOptionValue('normalHiSpeedLevel', raw.normalHiSpeedLevel));
  assign(settings, 'fixedDisplayArea', resolvePlayOptionValue('fixedDisplayArea', raw.fixedDisplayArea));
  assign(settings, 'floatingHiSpeed', resolvePlayOptionValue('floatingHiSpeed', raw.floatingHiSpeed));
  assign(settings, 'classicHiSpeed', booleanOf(raw.classicHiSpeed));
  assign(settings, 'judgeAlgorithm', oneOf(raw.judgeAlgorithm, ['combo', 'duration', 'lowest'] as const));
  assign(settings, 'gaugeAutoShift', resolvePlayOptionValue('gaugeAutoShift', raw.gaugeAutoShift));
  assign(settings, 'bmsonTotalMode', resolvePlayOptionValue('bmsonTotalMode', raw.bmsonTotalMode));
  assign(settings, 'openingMeasure', resolvePlayOptionValue('openingMeasure', raw.openingMeasure));
  assign(settings, 'bottomShiftableGauge', resolvePlayOptionValue('bottomShiftableGauge', raw.bottomShiftableGauge));
  assign(settings, 'scrollSection', resolvePlayOptionValue('scrollSection', raw.scrollSection));
  assign(settings, 'scrollRate', resolvePlayOptionValue('scrollRate', raw.scrollRate));
  assign(settings, 'scrollModifier', resolvePlayOptionValue('scrollModifier', raw.scrollModifier));
  assign(settings, 'mineModifier', resolvePlayOptionValue('mineModifier', raw.mineModifier));
  assign(settings, 'crazyJudge', resolvePlayOptionValue('crazyJudge', raw.crazyJudge));
  assign(settings, 'crazyHellJudge', booleanOf(raw.crazyHellJudge));
  assign(settings, 'crazyAddMine', booleanOf(raw.crazyAddMine));
  assign(settings, 'crazyNotes', resolvePlayOptionValue('crazyNotes', raw.crazyNotes));
  assign(settings, 'sevenToNinePattern', resolvePlayOptionValue('sevenToNinePattern', raw.sevenToNinePattern));
  assign(settings, 'sevenToNineType', resolvePlayOptionValue('sevenToNineType', raw.sevenToNineType));
  assign(settings, 'battleMode', resolvePlayOptionValue('battleMode', raw.battleMode));
  assign(settings, 'dBattleScratch', resolvePlayOptionValue('dBattleScratch', raw.dBattleScratch));
  assign(settings, 'gauge2P', resolvePlayOptionValue('gauge2P', raw.gauge2P));
  assign(settings, 'mRan1P', resolvePlayOptionValue('mRan1P', raw.mRan1P));
  assign(settings, 'mRan2P', resolvePlayOptionValue('mRan2P', raw.mRan2P));
  assign(settings, 'longNoteMode', resolvePlayOptionValue('longNoteMode', raw.longNoteMode));
  assign(settings, 'customJudge', resolvePlayOptionValue('customJudge', raw.customJudge));
  assign(settings, 'practice', resolvePlayOptionValue('practice', raw.practice));
  assign(settings, 'practiceGauge', resolvePlayOptionValue('practiceGauge', raw.practiceGauge));
  assign(settings, 'practiceGaugeCategory', resolvePlayOptionValue('practiceGaugeCategory', raw.practiceGaugeCategory));
  assign(settings, 'practiceStartGauge', resolvePlayOptionValue('practiceStartGauge', raw.practiceStartGauge));
  assign(settings, 'practiceJudgeRank', resolvePlayOptionValue('practiceJudgeRank', raw.practiceJudgeRank));
  assign(settings, 'practiceTotal', resolvePlayOptionValue('practiceTotal', raw.practiceTotal));
  assign(settings, 'practiceRestBefore', resolvePlayOptionValue('practiceRestBefore', raw.practiceRestBefore));
  assign(settings, 'practiceRestAfter', resolvePlayOptionValue('practiceRestAfter', raw.practiceRestAfter));
  assign(
    settings,
    'practiceCarriedLongNotes',
    resolvePlayOptionValue('practiceCarriedLongNotes', raw.practiceCarriedLongNotes),
  );
  assign(
    settings,
    'customJudgeKeyPerfectGreat',
    resolvePlayOptionValue('customJudgeKeyPerfectGreat', raw.customJudgeKeyPerfectGreat),
  );
  assign(settings, 'customJudgeKeyGreat', resolvePlayOptionValue('customJudgeKeyGreat', raw.customJudgeKeyGreat));
  assign(settings, 'customJudgeKeyGood', resolvePlayOptionValue('customJudgeKeyGood', raw.customJudgeKeyGood));
  assign(
    settings,
    'customJudgeScratchPerfectGreat',
    resolvePlayOptionValue('customJudgeScratchPerfectGreat', raw.customJudgeScratchPerfectGreat),
  );
  assign(
    settings,
    'customJudgeScratchGreat',
    resolvePlayOptionValue('customJudgeScratchGreat', raw.customJudgeScratchGreat),
  );
  assign(
    settings,
    'customJudgeScratchGood',
    resolvePlayOptionValue('customJudgeScratchGood', raw.customJudgeScratchGood),
  );
  assign(
    settings,
    'customJudgeLongNoteMargin',
    resolvePlayOptionValue('customJudgeLongNoteMargin', raw.customJudgeLongNoteMargin),
  );
  assign(settings, 'lr2ExtraMode', resolvePlayOptionValue('lr2ExtraMode', raw.lr2ExtraMode));
  assign(settings, 'lr2ExtraLevel', resolvePlayOptionValue('lr2ExtraLevel', raw.lr2ExtraLevel));
  assign(settings, 'extraNoteDepth', resolvePlayOptionValue('extraNoteDepth', raw.extraNoteDepth));
  assign(settings, 'extraNoteScratch', resolvePlayOptionValue('extraNoteScratch', raw.extraNoteScratch));
  assign(settings, 'longNoteRate', resolvePlayOptionValue('longNoteRate', raw.longNoteRate));
  assign(settings, 'longNoteModifier', resolvePlayOptionValue('longNoteModifier', raw.longNoteModifier));
  assign(settings, 'longNoteOverride', resolvePlayOptionValue('longNoteOverride', raw.longNoteOverride));
}

/** Picks the key bindings, ghost, ruleset, lane options, select-screen filters, display and volume settings. */
function pickControlAndDisplaySettings(raw: RawOptionSettings, settings: Partial<OptionSettings>): void {
  assign(settings, 'autoScratch1P', booleanOf(raw.autoScratch1P));
  assign(settings, 'autoScratch2P', booleanOf(raw.autoScratch2P));
  assign(settings, 'anyKey', booleanOf(raw.anyKey));
  if (raw.laneKeys !== undefined) settings.laneKeys = parseLaneKeys(raw.laneKeys);
  if (raw.controlKeys !== undefined) settings.controlKeys = parseControlKeys(raw.controlKeys);
  assign(settings, 'builtInControlScheme', oneOf(raw.builtInControlScheme, CONTROL_SCHEMES));
  if (raw.actionKeys !== undefined) settings.actionKeys = parseActionKeys(raw.actionKeys);
  assign(settings, 'playInSilentMode', booleanOf(raw.playInSilentMode));
  assign(settings, 'muted', booleanOf(raw.muted));
  assign(settings, 'tempoEnabled', booleanOf(raw.tempoEnabled));
  assign(settings, 'practiceTempoEnabled', booleanOf(raw.practiceTempoEnabled));
  assign(settings, 'bgaUseWebCodecs', booleanOf(raw.bgaUseWebCodecs));
  // `judgedNoteDisplay` (Judged notes: keep until its time, or hide on judge) was removed: a stored value is ignored; a
  // judged note always stays until its time, as in LR2 and beatoraja.
  assign(settings, 'ghost', oneOf(raw.ghost, GHOST_SOURCES));
  assign(settings, 'ghostMode', oneOf(raw.ghostMode, GHOST_MODES));
  assign(settings, 'nonstopPlacement', oneOf(raw.nonstopPlacement, ['intended', 'lr2'] as const));
  assign(settings, 'judgeRuleset', isRulesetId(raw.judgeRuleset) ? raw.judgeRuleset : undefined);
  assign(settings, 'gauge', isGaugePick(raw.gauge) ? raw.gauge : undefined);
  assign(settings, 'hRandomThresholdBPM', resolvePlayOptionValue('hRandomThresholdBPM', raw.hRandomThresholdBPM));
  for (const key of [
    'randomFixedLane1P',
    'randomFixedLane2P',
    'randomSeed1P',
    'randomSeed2P',
    'lr2RandomScratch1P',
    'lr2RandomScratch2P',
  ] as const)
    assign(settings, key, resolvePlayOptionValue(key, raw[key]));
  assign(settings, 'random1P', resolvePlayOptionValue('random1P', raw.random1P));
  assign(settings, 'random2P', resolvePlayOptionValue('random2P', raw.random2P));
  assign(settings, 'sort', oneOf(raw.sort, SORT_CYCLE));
  assign(settings, 'keysFilter', oneOf(raw.keysFilter, SUPPORTED_KEYS_FILTERS));
  assign(settings, 'difficultyFilter', oneOf(raw.difficultyFilter, DIFFICULTY_FILTER_CYCLE));
  assign(settings, 'confirmDroppedSkin', booleanOf(raw.confirmDroppedSkin));
  assign(settings, 'skipDroppedSkin', booleanOf(raw.skipDroppedSkin));
  if (typeof raw.lr2ThemeName === 'string') settings.lr2ThemeName = raw.lr2ThemeName;
  const paths = raw.beatorajaSkinPaths;
  if (paths && typeof paths === 'object' && !Array.isArray(paths)) {
    settings.beatorajaSkinPaths = Object.fromEntries(
      Object.entries(paths).filter(([type, path]) => /^\d+$/.test(type) && typeof path === 'string'),
    );
  }
  assign(settings, 'skinFamilyOverride', oneOf(raw.skinFamilyOverride, SKIN_FAMILIES));
  assign(settings, 'hiddenSudden1P', oneOf(raw.hiddenSudden1P, PLAY_OPTION_CHOICES.hiddenSudden1P!));
  assign(settings, 'hiddenSudden2P', oneOf(raw.hiddenSudden2P, PLAY_OPTION_CHOICES.hiddenSudden2P!));
  assign(settings, 'laneCover', booleanOf(raw.laneCover));
  if (typeof raw.shutter === 'number' && Number.isFinite(raw.shutter)) settings.shutter = clampShutter(raw.shutter);
  assign(settings, 'displayAreaInfo', oneOf(raw.displayAreaInfo, PLAY_OPTION_CHOICES.displayAreaInfo!));
  assign(settings, 'bga', oneOf(raw.bga, PLAY_OPTION_CHOICES.bga!));
  assign(settings, 'bgaSize', oneOf(raw.bgaSize, PLAY_OPTION_CHOICES.bgaSize!));
  assign(settings, 'scoreGraph', booleanOf(raw.scoreGraph));
  assign(settings, 'hsFix', oneOf(raw.hsFix, PLAY_OPTION_CHOICES.hsFix!));
  assign(settings, 'skinEffects', oneOf(raw.skinEffects, SKIN_EFFECTS));
  assign(settings, 'playLayout', oneOf(raw.playLayout, PLAY_LAYOUTS));
  assign(settings, 'renderer', oneOf(raw.renderer, RENDERERS));
  assign(settings, 'tempoPitchMode', oneOf(raw.tempoPitchMode, ['pitch', 'keep-pitch'] as const));
  assign(settings, 'practiceTempoPitchMode', oneOf(raw.practiceTempoPitchMode, ['pitch', 'keep-pitch'] as const));
  assign(settings, 'tempoStretchAlgorithm', oneOf(raw.tempoStretchAlgorithm, ['wsola', 'signalsmith'] as const));
  assign(settings, 'masterVolume', percentOf(raw.masterVolume));
  assign(settings, 'keyVolume', percentOf(raw.keyVolume));
  assign(settings, 'bgmVolume', percentOf(raw.bgmVolume));
}

/** Picks the settings stored as numbers, strings and nested objects that need their own checks. */
function pickStructuredSettings(raw: RawOptionSettings, settings: Partial<OptionSettings>): void {
  if (typeof raw.tempoPercent === 'number' && Number.isFinite(raw.tempoPercent)) {
    settings.tempoPercent = parseStoredPlayTempoSettings(
      JSON.stringify({ tempoPercent: raw.tempoPercent }),
    ).tempoPercent;
  }
  if (typeof raw.practiceTempoPercent === 'number' && Number.isFinite(raw.practiceTempoPercent))
    settings.practiceTempoPercent = clampTempoPercent(raw.practiceTempoPercent);
  if (typeof raw.hiSpeed === 'number')
    assign(
      settings,
      'hiSpeed',
      raw.floatingHiSpeed === true ? clampFloatingHiSpeed(raw.hiSpeed) : snapHiSpeed(raw.hiSpeed),
    );
  if (
    typeof raw.bgaResizeMaxEdgePx === 'number' &&
    raw.bgaResizeMaxEdgePx >= 0 &&
    Number.isFinite(raw.bgaResizeMaxEdgePx)
  ) {
    settings.bgaResizeMaxEdgePx = Math.round(raw.bgaResizeMaxEdgePx);
  }
  if (typeof raw.renderResolution === 'number' && Number.isFinite(raw.renderResolution)) {
    settings.renderResolution = raw.renderResolution;
  }
  if (typeof raw.workerCount === 'number' && Number.isInteger(raw.workerCount) && raw.workerCount >= 1) {
    settings.workerCount = raw.workerCount;
  }
  if (typeof raw.builtInSkin === 'string' && raw.builtInSkin.length > 0 && raw.builtInSkin.length < 80) {
    settings.builtInSkin = raw.builtInSkin;
  }
  if (
    typeof raw.recordingFormat === 'string' &&
    recordingFormatKey(parseRecordingFormatKey(raw.recordingFormat)) === raw.recordingFormat
  ) {
    settings.recordingFormat = raw.recordingFormat;
  }
  if (
    typeof raw.recordingQuality === 'string' &&
    parseRecordingQuality(raw.recordingQuality) === raw.recordingQuality
  ) {
    settings.recordingQuality = raw.recordingQuality;
  }
  if (typeof raw.replayView === 'object' && raw.replayView !== null) {
    settings.replayView = parseStoredReplayView(JSON.stringify(raw.replayView));
  }
  if (typeof raw.compressorTuning === 'object' && raw.compressorTuning !== null) {
    settings.compressorTuning = parseCompressorTunings(JSON.stringify(raw.compressorTuning));
  }
  if (typeof raw.skinSettings === 'object' && raw.skinSettings !== null && !Array.isArray(raw.skinSettings)) {
    settings.skinSettings = Object.fromEntries(
      parseStoredSkinSettings(JSON.stringify({ version: 0, skins: raw.skinSettings })),
    );
  }
}

/** Picks the lists of the owner's library and their favourites. */
function pickLibraryLists(raw: RawOptionSettings, settings: Pick<Partial<OptionSettings>, LibraryList>): void {
  if (Array.isArray(raw.courseTableURLs)) {
    settings.courseTableURLs = parseStoredCourseTableURLs(JSON.stringify(raw.courseTableURLs));
  }
  if (Array.isArray(raw.removedDefaultCourseTableURLs)) {
    settings.removedDefaultCourseTableURLs = parseStoredCourseTableURLs(
      JSON.stringify(raw.removedDefaultCourseTableURLs),
    );
  }
  if (Array.isArray(raw.bemuseServerURLs)) {
    const urls = parseStoredBemuseServerURLs(JSON.stringify(raw.bemuseServerURLs));
    if (urls.length > 0 || raw.bemuseServerURLs.length === 0) settings.bemuseServerURLs = urls;
  }
  if (Array.isArray(raw.folderOnlySourceURLs)) {
    const urls = new Set<string>();
    for (const url of raw.folderOnlySourceURLs) {
      if (typeof url !== 'string') continue;
      const checked = checkExternalURL(url);
      if (checked.ok) urls.add(checked.url);
    }
    settings.folderOnlySourceURLs = [...urls];
  }
  if (Array.isArray(raw.externalSources)) settings.externalSources = parseExternalSources(raw.externalSources);
  if (typeof raw.favorites === 'object' && raw.favorites !== null && !Array.isArray(raw.favorites)) {
    settings.favorites = parseStoredFavorites(JSON.stringify(raw.favorites));
  }
}

/** The stored settings a page can use: every option of this version whose value it can read. */
export function checkOptionSettings(raw: RawOptionSettings): Partial<OptionSettings> {
  const settings: Partial<OptionSettings> = {};
  // The settings this document was saved with default to LR2 rules, as a fresh visit does.
  pickAppSettings(raw, settings);
  pickPlayOptionSettings(raw, settings);
  pickControlAndDisplaySettings(raw, settings);
  pickStructuredSettings(raw, settings);
  pickLibraryLists(raw, settings);
  return settings;
}

/** The lists of {@link checkOptionSettings} alone. */
export function checkLibraryLists(raw: RawOptionSettings): Pick<Partial<OptionSettings>, LibraryList> {
  const lists: Pick<Partial<OptionSettings>, LibraryList> = {};
  pickLibraryLists(raw, lists);
  return lists;
}

/**
 * Whether a newer player wrote the settings of the page's owner. This one then starts at the defaults, keeps what is
 * changed in memory, and neither stores nor sends any of it.
 */
export function optionSettingsAreNewer(storage: Pick<PlayerStorage, 'getItem'> | undefined): boolean {
  try {
    const text = storage?.getItem(storageKey(OPTION_SETTINGS_STORAGE_KEY));
    return isFromNewerPlayer(text, LOCAL_STORAGE[OPTION_SETTINGS_STORAGE_KEY].document);
  } catch {
    return false;
  }
}

/** The saved document, or nothing when this browser has never written one. */
export function readStoredOptionSettings(
  storage: Pick<PlayerStorage, 'getItem'> | undefined,
): OptionSettingsDocument | undefined {
  try {
    const own = parseOptionSettingsDocument(storage?.getItem(storageKey(OPTION_SETTINGS_STORAGE_KEY)));
    if (own || !currentLibraryOwner() || optionSettingsAreNewer(storage)) return own;
    // Retain the device's controls on first use. Unattributed favourites stay in the original document.
    const previous = parseOptionSettingsDocument(storage?.getItem(formerSharedKey(OPTION_SETTINGS_STORAGE_KEY)));
    if (!previous || previous.deleted) return undefined;
    const settings = withoutLists(previous.settings);
    if (storage && mayImportDeviceSources(storage))
      for (const key of LIBRARY_LISTS)
        if (key !== 'favorites' && previous.settings[key] !== undefined) settings[key] = previous.settings[key];
    return { ...previous, settings, updatedAt: 0 };
  } catch {
    return undefined;
  }
}

/**
 * The settings a page starts from, once its owner is known: read them once and hand them on, since a second reader is a
 * second copy to keep in step. The document counts alone, apart from two cases. A page whose owner cannot be verified
 * takes the device's own settings from the shared keys, and the first owner of this browser takes over what earlier
 * versions kept there. Later owners do not: those values may be another account's.
 */
export function readPageOptionSettings(storage: Pick<PlayerStorage, 'getItem'> | undefined): Partial<OptionSettings> {
  const saved = checkOptionSettings(readStoredOptionSettings(storage)?.settings ?? {});
  try {
    // Every save writes the shared keys, so they are at least as new as the document of such a page.
    if (currentLibraryOwner() === UNVERIFIED_OWNER)
      return { ...saved, ...checkOptionSettings(readDeviceSettings(storage)) };
    if (storage && mayImportDeviceSources(storage))
      return { ...checkOptionSettings(readFormerSharedSettings(storage)), ...saved };
  } catch {
    // Blocked storage holds nothing to read.
  }
  return saved;
}

/** Copies saved fields onto the Options dialog state. Fields the document leaves out stay as they are. */
export function overlayOptionSettings(state: PlayerGUIState, settings: Partial<OptionSettings>): void {
  const assignState = <K extends keyof PlayerGUIState & keyof OptionSettings>(key: K): void => {
    const value = settings[key];
    if (value !== undefined) state[key] = value as PlayerGUIState[K];
  };
  assignState('autoPlay');
  assignState('autoPauseOnBlur');
  assignState('showFPS');
  assignState('showAllOptions');
  assignState('loudnessNormalization');
  assignState('loudnessOffsetDb');
  assignState('outputBuffer');
  assignState('outputLatencyCompensation');
  assignState('compressor');
  assignState('compressorEngine');
  assignState('compressorKey');
  assignState('compressorBGM');
  assignState('compressorMaster');
  assignState('bgaResizeMaxEdgePx');
  assignState('bgaUseWebCodecs');
  assignState('bgaTranscodeQuality');
  assignState('showInvisibleNotes');
  assignState('guideStop');
  assignState('guideScroll');
  assignState('guideSpeed');
  assignState('ghost');
  assignState('ghostMode');
  assignState('autoSaveReplay');
  assignState('replayDeviceNames');
  assignState('bemuseReplayGain');
  assignState('replaySlotAutoSave1');
  assignState('replaySlotAutoSave2');
  assignState('replaySlotAutoSave3');
  assignState('replaySlotAutoSave4');
  assignState('courseAutoAdvance');
  assignState('nonstopPlacement');
  assignState('submitToScoreboard');
  assignState('scoreboardSubmitRule');
  assignState('judgeRuleset');
  assignState('gauge');
  assignState('random1P');
  assignState('hRandomThresholdBPM');
  assignState('randomSeed1P');
  assignState('randomSeed2P');
  assignState('randomFixedLane1P');
  assignState('randomFixedLane2P');
  assignState('lr2RandomScratch1P');
  assignState('lr2RandomScratch2P');
  assignState('random2P');
  assignState('dpFlip');
  assignState('bpmGuide');
  assignState('bpmChangeWarning');
  assignState('guideSE');
  assignState('windowHold');
  assignState('judgeCounts');
  assignState('judgeDetailSplit');
  assignState('judgeDetail');
  assignState('judgeTargetDiff');
  assignState('scoreTargetRate');
  assignState('judgePosition');
  assignState('judgeDisplay');
  assignState('laneBrightness');
  assignState('scoreTarget');
  assignState('markProcessedNotes');
  assignState('showJudgeArea');
  assignState('lr2AddMines');
  assignState('lr2AddLongNotes');
  assignState('lr2Loudness');
  assignState('lr2AddNotes');
  assignState('lr2Gambol');
  assignState('lr2SideJump');
  assignState('lr2SpiralEffect');
  assignState('lr2Wave');
  assignState('lr2SinCurve');
  assignState('lr2Nabeatsu');
  assignState('lr2Heartbeat');
  assignState('lr2Char');
  assignState('lr2SuperLoop');
  assignState('lr2Tornado');
  assignState('lr2Earthquake');
  assignState('lr2Acceleration');
  assignState('autoScratchNotes');
  assignState('playSide');
  assignState('judgeTimingAutoAdjust');
  assignState('visualConstant');
  assignState('noteDurationMs');
  assignState('lift1P');
  assignState('lift2P');
  assignState('liftOn1P');
  assignState('liftOn2P');

  assignState('constantFadeMs');
  assignState('judgeTimingMs');
  assignState('normalHiSpeedLevel');
  assignState('classicHiSpeed');
  assignState('floatingHiSpeed');
  assignState('fixedDisplayArea');
  assignState('judgeAlgorithm');
  assignState('longNoteModifier');
  assignState('longNoteRate');
  assignState('longNoteOverride');
  assignState('sevenToNinePattern');
  assignState('sevenToNineType');
  assignState('battleMode');
  assignState('dBattleScratch');
  assignState('gauge2P');
  assignState('mRan1P');
  assignState('mRan2P');
  assignState('longNoteMode');
  assignState('customJudge');
  assignState('practice');
  assignState('practiceGauge');
  assignState('practiceGaugeCategory');
  assignState('practiceStartGauge');
  assignState('practiceJudgeRank');
  assignState('practiceTotal');
  assignState('practiceRestBefore');
  assignState('practiceRestAfter');
  assignState('practiceCarriedLongNotes');
  assignState('practiceTempoEnabled');
  assignState('practiceTempoPercent');
  assignState('practiceTempoPitchMode');
  assignState('customJudgeKeyPerfectGreat');
  assignState('customJudgeKeyGreat');
  assignState('customJudgeKeyGood');
  assignState('customJudgeScratchPerfectGreat');
  assignState('customJudgeScratchGreat');
  assignState('customJudgeScratchGood');
  assignState('customJudgeLongNoteMargin');
  assignState('lr2ExtraMode');
  assignState('lr2ExtraLevel');
  assignState('extraNoteDepth');
  assignState('extraNoteScratch');
  assignState('mineModifier');
  assignState('crazyJudge');
  assignState('crazyHellJudge');
  assignState('crazyAddMine');
  assignState('crazyNotes');
  assignState('scrollModifier');
  assignState('scrollSection');
  assignState('scrollRate');
  assignState('gaugeAutoShift');
  assignState('bmsonTotalMode');
  assignState('openingMeasure');
  assignState('bottomShiftableGauge');
  assignState('autoScratch1P');
  assignState('autoScratch2P');
  assignState('anyKey');
  assignState('laneKeys');
  assignState('controlKeys');
  assignState('builtInControlScheme');
  assignState('actionKeys');
  assignState('sort');
  assignState('keysFilter');
  assignState('difficultyFilter');
  assignState('confirmDroppedSkin');
  assignState('skipDroppedSkin');
  assignState('skinFamilyOverride');
  assignState('lr2ThemeName');
  assignState('beatorajaSkinPaths');
  assignState('masterVolume');
  assignState('muted');
  assignState('keyVolume');
  assignState('bgmVolume');
  assignState('playInSilentMode');
  assignState('tempoEnabled');
  assignState('tempoPercent');
  assignState('tempoPitchMode');
  assignState('tempoStretchAlgorithm');
  assignState('replayView');
  assignState('hiSpeed');
  assignState('hsFix');
  assignState('displayAreaInfo');
  assignState('bga');
  assignState('bgaSize');
  assignState('scoreGraph');
  assignState('hiddenSudden1P');
  assignState('hiddenSudden2P');
  assignState('laneCover');
  assignState('shutter');
  assignState('builtInSkin');
  assignState('skinEffects');
  assignState('renderResolution');
  assignState('playLayout');
  assignState('renderer');
  assignState('recordingFormat');
  assignState('recordGameplay');
  assignState('recordingResultSeconds');
  assignState('recordingQuality');
}

/** The settings kept beside the Options dialog's state, which {@link captureOptionSettings} adds to its document. */
export interface OptionSettingsExtras {
  compressorTuning: Record<TunableCompressor, CompressorTuning>;
  skinSettings: ReadonlyMap<string, Record<string, StoredSkinSettingValue>>;
  courseTableURLs: readonly string[];
  removedDefaultCourseTableURLs: readonly string[];
  bemuseServerURLs: readonly string[];
  externalSources: readonly ExternalSource[];
  folderOnlySourceURLs?: readonly string[];
  /** The select screen's favourites; the check copies them, and leaves them out when there are none. */
  favorites?: BrowseFavorites;
  workerCount: number;
  updatedAt?: number;
}

/** PRACTICE's settings on the live Options dialog, its own tempo included. */
function capturePracticeSettings(state: PlayerGUIState): Partial<OptionSettings> {
  return {
    practiceGauge: state.practiceGauge,
    practiceGaugeCategory: state.practiceGaugeCategory,
    practiceStartGauge: state.practiceStartGauge,
    practiceJudgeRank: state.practiceJudgeRank,
    practiceTotal: state.practiceTotal,
    practiceRestBefore: state.practiceRestBefore,
    practiceRestAfter: state.practiceRestAfter,
    practiceCarriedLongNotes: state.practiceCarriedLongNotes,
    practiceTempoEnabled: state.practiceTempoEnabled,
    practiceTempoPercent: state.practiceTempoPercent,
    practiceTempoPitchMode: state.practiceTempoPitchMode,
  };
}

/** The live Options dialog, plus the settings kept beside it, as one document. */
export function captureOptionSettings(state: PlayerGUIState, extras: OptionSettingsExtras): OptionSettingsDocument {
  const settings: Partial<OptionSettings> = {
    autoPlay: state.autoPlay,
    autoPauseOnBlur: state.autoPauseOnBlur,
    showFPS: state.showFPS,
    showAllOptions: state.showAllOptions,
    loudnessNormalization: state.loudnessNormalization,
    loudnessOffsetDb: state.loudnessOffsetDb,
    outputBuffer: state.outputBuffer,
    outputLatencyCompensation: state.outputLatencyCompensation,
    compressor: state.compressor,
    compressorEngine: state.compressorEngine,
    compressorKey: state.compressorKey,
    compressorBGM: state.compressorBGM,
    compressorMaster: state.compressorMaster,
    bgaResizeMaxEdgePx: state.bgaResizeMaxEdgePx,
    bgaUseWebCodecs: state.bgaUseWebCodecs,
    bgaTranscodeQuality: state.bgaTranscodeQuality,
    showInvisibleNotes: state.showInvisibleNotes,
    guideStop: state.guideStop,
    guideScroll: state.guideScroll,
    guideSpeed: state.guideSpeed,
    ghost: state.ghost,
    ghostMode: state.ghostMode,
    autoSaveReplay: state.autoSaveReplay,
    replayDeviceNames: state.replayDeviceNames,
    bemuseReplayGain: state.bemuseReplayGain,
    replaySlotAutoSave1: state.replaySlotAutoSave1,
    replaySlotAutoSave2: state.replaySlotAutoSave2,
    replaySlotAutoSave3: state.replaySlotAutoSave3,
    replaySlotAutoSave4: state.replaySlotAutoSave4,
    courseAutoAdvance: state.courseAutoAdvance,
    nonstopPlacement: state.nonstopPlacement,
    submitToScoreboard: state.submitToScoreboard,
    scoreboardSubmitRule: state.scoreboardSubmitRule,
    judgeRuleset: state.judgeRuleset,
    gauge: state.gauge,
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
    ...capturePracticeSettings(state),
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
    anyKey: state.anyKey,
    laneKeys: state.laneKeys,
    controlKeys: state.controlKeys,
    builtInControlScheme: state.builtInControlScheme,
    actionKeys: state.actionKeys,
    sort: state.sort,
    keysFilter: state.keysFilter,
    difficultyFilter: state.difficultyFilter,
    confirmDroppedSkin: state.confirmDroppedSkin,
    skipDroppedSkin: state.skipDroppedSkin,
    lr2ThemeName: state.lr2ThemeName,
    beatorajaSkinPaths: state.beatorajaSkinPaths,
    skinFamilyOverride: state.skinFamilyOverride,
    masterVolume: state.masterVolume,
    muted: state.muted,
    keyVolume: state.keyVolume,
    bgmVolume: state.bgmVolume,
    playInSilentMode: state.playInSilentMode,
    tempoEnabled: state.tempoEnabled,
    tempoPercent: state.tempoPercent,
    tempoPitchMode: state.tempoPitchMode,
    tempoStretchAlgorithm: state.tempoStretchAlgorithm,
    replayView: { ...state.replayView },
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
    builtInSkin: state.builtInSkin,
    skinEffects: state.skinEffects,
    renderResolution: state.renderResolution,
    playLayout: state.playLayout,
    renderer: state.renderer,
    recordingFormat: state.recordingFormat,
    recordGameplay: state.recordGameplay,
    recordingResultSeconds: state.recordingResultSeconds,
    recordingQuality: state.recordingQuality,
    workerCount: extras.workerCount,
    compressorTuning: extras.compressorTuning,
    skinSettings: Object.fromEntries(extras.skinSettings),
    courseTableURLs: [...extras.courseTableURLs],
    removedDefaultCourseTableURLs: [...extras.removedDefaultCourseTableURLs],
    bemuseServerURLs: [...extras.bemuseServerURLs],
    ...(extras.folderOnlySourceURLs ? { folderOnlySourceURLs: [...extras.folderOnlySourceURLs] } : {}),
    externalSources: extras.externalSources.map((source) => ({ ...source })),
    favorites: extras.favorites,
  };
  return {
    version: DOCUMENT_VERSION,
    updatedAt: extras.updatedAt ?? Date.now(),
    settings: checkOptionSettings(settings),
  };
}

/**
 * Writes the document, the lists its owner's library reads, and the device settings (`DEVICE_SETTINGS`); none of them
 * over a newer player's document ({@link optionSettingsAreNewer}).
 */
export function writeOptionSettings(document: OptionSettingsDocument, storage: StorageLike | undefined): void {
  if (!storage || optionSettingsAreNewer(storage)) return;
  if (currentLibraryOwner() === UNVERIFIED_OWNER) document = { ...document, settings: withoutLists(document.settings) };
  const settings = checkOptionSettings(document.settings);
  try {
    storage.setItem(storageKey(OPTION_SETTINGS_STORAGE_KEY), JSON.stringify(document));
    writeDeviceSettings(settings, storage);
    if (settings.courseTableURLs)
      storage.setItem(storageKey(COURSE_TABLE_URLS_STORAGE_KEY), JSON.stringify(settings.courseTableURLs));
    // Older clients send the table list without removal metadata. The previous list's
    // removals must not hide tables restored by the incoming list.
    if (settings.courseTableURLs || settings.removedDefaultCourseTableURLs) {
      storage.setItem(
        storageKey(REMOVED_DEFAULT_COURSE_TABLE_URLS_STORAGE_KEY),
        JSON.stringify(settings.removedDefaultCourseTableURLs ?? []),
      );
    }
    if (settings.bemuseServerURLs)
      storage.setItem(storageKey(BEMUSE_SERVER_URLS_STORAGE_KEY), JSON.stringify(settings.bemuseServerURLs));
    if (settings.externalSources) {
      storage.setItem(storageKey(EXTERNAL_SOURCES_STORAGE_KEY), JSON.stringify(settings.externalSources));
    }
    if (settings.favorites) storage.setItem(storageKey(FAVORITES_STORAGE_KEY), JSON.stringify(settings.favorites));
  } catch {
    // Blocked or full storage: the visit still has the values in memory.
  }
}

/**
 * Returns the options kept in this browser to their defaults, and leaves everything else a player has: the lists of the
 * library and the favourites, which the document holds as well, and every key that is not an option's. The document of
 * earlier versions, which any owner may still start from, loses its options too. A newer player's document stays as it is.
 */
export function resetStoredOptions(updatedAt: number, storage: PlayerStorage | undefined): void {
  const own = readStoredOptionSettings(storage);
  clearOptionKeys(storage);
  const reset = (key: StorageKey, document: OptionSettingsDocument | undefined): void => {
    if (document) storage?.setItem(key, JSON.stringify({ ...document, settings: withoutOptions(document.settings) }));
  };
  try {
    reset(
      formerSharedKey(OPTION_SETTINGS_STORAGE_KEY),
      parseOptionSettingsDocument(storage?.getItem(formerSharedKey(OPTION_SETTINGS_STORAGE_KEY))),
    );
    reset(storageKey(OPTION_SETTINGS_STORAGE_KEY), own && { ...own, updatedAt });
  } catch {
    // Blocked storage holds nothing to reset.
  }
}
