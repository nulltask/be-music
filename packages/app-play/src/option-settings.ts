import { checkExternalURL } from './services/external-url.ts';
import {
  libraryKey,
  currentLibraryOwner,
  UNVERIFIED_OWNER,
  OPTION_SETTINGS_STORAGE_KEY,
  mayImportDeviceSources,
  readSourceSetting,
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
import {
  isGaugePick,
  isRulesetId,
  migrateOptionValue,
  renameLegacyRuleset,
  type RulesetId,
} from '@be-music/player-engine/ruleset';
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
import {
  BEMUSE_SERVER_URLS_STORAGE_KEY,
  parseStoredBemuseServerURLs,
  readStoredBemuseServerURLs,
} from './bemuse-server.ts';
import {
  EXTERNAL_SOURCES_STORAGE_KEY,
  parseExternalSources,
  readStoredExternalSources,
  type ExternalSource,
} from './services/external-sources.ts';
import { parseCompressorTunings, type CompressorTuning } from './compressor-tuning.ts';
import { parseStoredHiSpeed, HI_SPEED_STORAGE_KEY } from './hi-speed-storage.ts';
import { parseStoredPlayTempoSettings, PLAY_TEMPO_STORAGE_KEY, type PlayTempoSettings } from './play-tempo-settings.ts';
import {
  parseRecordingFormatKey,
  parseRecordingQuality,
  recordingFormatKey,
  RECORDING_RESULT_MAX_SECONDS,
} from './recording-format-choice.ts';
import type { RecordingQuality } from '@be-music/player-browser/recording';
import { parseStoredRenderResolution, RENDER_RESOLUTION_STORAGE_KEY } from './render-resolution.ts';
import { parseStoredReplayView, REPLAY_VIEW_STORAGE_KEY } from './replay-view-settings.ts';
import { parseStoredSkinSettings, serializeStoredSkinSettings, type StoredSkinSettingValue } from './skin-settings.ts';
import {
  parseStoredPlayInSilentMode,
  PLAY_IN_SILENT_MODE_STORAGE_KEY,
  serializePlayInSilentMode,
} from './silent-mode-playback.ts';
import { SCOREBOARD_SUBMIT_RULES } from './scoreboard-submit-rule.ts';
import { REPLAY_AUTO_SAVE_RULES, type ReplayAutoSaveRule } from './services/replay-slots.ts';
import { GHOST_MODES, GHOST_SOURCES } from './services/ghost.ts';
import { FAVORITES_STORAGE_KEY, parseStoredFavorites, readStoredFavorites } from './services/favorites-storage.ts';
import type { BrowseFavorites } from '@be-music/player-scene-model';
import type { PlayerGUIState, SkinFamilyOverride } from './types.ts';
import { WORKER_COUNT_STORAGE_KEY } from './worker-settings.ts';
import { parseLaneKeys } from './lane-keys.ts';
import { CONTROL_SCHEMES, parseActionKeys, parseControlKeys } from './control-keys.ts';
import type { ControlActionOverrides, ControlKeyOverrides, ControlScheme } from '@be-music/player-browser/host';
import type { LaneKeyOverrides } from '@be-music/player-engine/lanes';

/** `localStorage` key of the whole Options dialog document. Reset deletes it with the other `be-music.*` settings. */
export { OPTION_SETTINGS_STORAGE_KEY };
/**
 * The stored document's revision. `0` while the shape is still being defined: it may change incompatibly without the
 * number moving. Any other stamp is unreadable. The worker copy uses the same number. Values are migrated as they are
 * read instead (`pickSettings`): a bare RANDOM, S-RANDOM, CONVERGE or BATTLE becomes the stored ruleset's qualified one
 * (ADR 0019).
 */
const DOCUMENT_VERSION = 0;

type RandomMode = PlayerGUIState['random1P'];
type SkinEffects = PlayerGUIState['skinEffects'];
type PlayLayout = PlayerGUIState['playLayout'];

/** Every Options dialog value that survives a reload. Absent fields keep the visit's own default. */
export interface OptionSettings {
  autoPlay: boolean;
  autoPauseOnBlur: boolean;
  showFPS: boolean;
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

/** The document in `localStorage` and on the player origin. `settings` holds only the fields that were saved. */
export interface OptionSettingsDocument {
  version: 0;
  updatedAt: number;
  settings: Partial<OptionSettings>;
  /** Reset barrier kept remotely without retaining any settings values. */
  deleted?: true;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const SKIN_FAMILIES: readonly SkinFamilyOverride[] = ['auto', 'default', 'lr2', 'beatoraja'];
const SKIN_EFFECTS: readonly SkinEffects[] = ['full', 'reduced', 'off'];
const PLAY_LAYOUTS: readonly PlayLayout[] = ['auto', 'standard', 'touch'];
const RENDERERS: readonly PlayerGUIState['renderer'][] = ['webgl', 'webgpu'];
const RENDERER_KEY = 'be-music.renderer';
const VOLUME_KEY = 'be-music.volumes';
const BUILT_IN_SKIN_KEY = 'be-music.built-in-skin';
const SKIN_EFFECTS_KEY = 'be-music.skin-effects';
const PLAY_LAYOUT_KEY = 'be-music.play-layout';
const RECORDING_FORMAT_KEY = 'be-music.recording-format';
const COMPRESSOR_TUNING_KEY = 'be-music.compressor-tuning';
const SKIN_SETTINGS_KEY = 'be-music.skin-settings';

function removeSources(document: OptionSettingsDocument): void {
  delete document.settings.folderOnlySourceURLs;
  delete document.settings.externalSources;
  delete document.settings.bemuseServerURLs;
  delete document.settings.courseTableURLs;
  delete document.settings.removedDefaultCourseTableURLs;
}

const LEGACY_KEYS = [
  VOLUME_KEY,
  PLAY_IN_SILENT_MODE_STORAGE_KEY,
  PLAY_TEMPO_STORAGE_KEY,
  REPLAY_VIEW_STORAGE_KEY,
  HI_SPEED_STORAGE_KEY,
  BUILT_IN_SKIN_KEY,
  SKIN_EFFECTS_KEY,
  RENDER_RESOLUTION_STORAGE_KEY,
  PLAY_LAYOUT_KEY,
  RECORDING_FORMAT_KEY,
  WORKER_COUNT_STORAGE_KEY,
  COMPRESSOR_TUNING_KEY,
  SKIN_SETTINGS_KEY,
  FAVORITES_STORAGE_KEY,
] as const;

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
  return { version: DOCUMENT_VERSION, updatedAt, settings: pickSettings(settings as Record<string, unknown>) };
}

/**
 * A stored lane option or battle mode, valid and source-qualified: a bare colliding value (RANDOM, S-RANDOM, CONVERGE,
 * BATTLE) from before ADR 0019 is the ruleset the document was saved with, as it meant then. The migration runs once in
 * effect: the qualified value is what the next save writes.
 */
function migrateStoredOption<K extends 'random1P' | 'random2P' | 'battleMode'>(
  key: K,
  value: unknown,
  ruleset: RulesetId,
): OptionSettings[K] | undefined {
  const valid = resolvePlayOptionValue(key, value);
  if (valid === undefined) return undefined;
  const migrated = migrateOptionValue(valid, ruleset);
  return (resolvePlayOptionValue(key, migrated) ?? valid) as OptionSettings[K];
}

/** Picks the app, audio, guide, replay and Scoreboard settings. */
function pickAppSettings(raw: Record<string, unknown>, settings: Partial<OptionSettings>): void {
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
  // Guide: STOP was part of BPM GUIDE before it had its own switch: a document without one keeps STOPs with BPM.
  assign(
    settings,
    'guideStop',
    booleanOf(raw.guideStop) ?? (raw.guideBPM === undefined ? booleanOf(raw.bpmGuide) : undefined),
  );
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
  // Saved before the Leaderboard became the Scoreboard: read the former keys when the new ones are absent.
  assign(settings, 'submitToScoreboard', booleanOf(raw.submitToScoreboard ?? raw.submitToLeaderboard));
  assign(
    settings,
    'scoreboardSubmitRule',
    oneOf(raw.scoreboardSubmitRule ?? raw.leaderboardSubmitRule, SCOREBOARD_SUBMIT_RULES),
  );
  assign(settings, 'dpFlip', booleanOf(raw.dpFlip));
  assign(settings, 'bpmGuide', booleanOf(raw.bpmGuide));
  assign(settings, 'bpmChangeWarning', booleanOf(raw.bpmChangeWarning));
}

/** Picks the play options: judge display, LR2 modifiers, gauges, practice and custom judge windows. */
function pickPlayOptionSettings(
  raw: Record<string, unknown>,
  settings: Partial<OptionSettings>,
  storedRuleset: RulesetId,
): void {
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
  // A boolean from before the modes is beatoraja's switch.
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
  assign(settings, 'battleMode', migrateStoredOption('battleMode', raw.battleMode, storedRuleset));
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
function pickControlAndDisplaySettings(
  raw: Record<string, unknown>,
  settings: Partial<OptionSettings>,
  storedRuleset: RulesetId,
): void {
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
  assign(settings, 'bgaUseWebCodecs', booleanOf(raw.bgaUseWebCodecs));
  // `judgedNoteDisplay` (Judged notes: keep until its time, or hide on judge) was removed: a stored value is ignored
  // and goes with the next save; a judged note always stays until its time, as in LR2 and beatoraja.
  // `LEADERBOARD_TOP` is the ghost source's value from before the Leaderboard became the Scoreboard.
  assign(settings, 'ghost', oneOf(raw.ghost === 'LEADERBOARD_TOP' ? 'SCOREBOARD_TOP' : raw.ghost, GHOST_SOURCES));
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
  assign(settings, 'random1P', migrateStoredOption('random1P', raw.random1P, storedRuleset));
  assign(settings, 'random2P', migrateStoredOption('random2P', raw.random2P, storedRuleset));
  assign(settings, 'sort', oneOf(raw.sort, SORT_CYCLE));
  assign(settings, 'keysFilter', oneOf(raw.keysFilter, SUPPORTED_KEYS_FILTERS));
  assign(settings, 'difficultyFilter', oneOf(raw.difficultyFilter, DIFFICULTY_FILTER_CYCLE));
  assign(settings, 'confirmDroppedSkin', booleanOf(raw.confirmDroppedSkin));
  assign(settings, 'skipDroppedSkin', booleanOf(raw.skipDroppedSkin));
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
  assign(settings, 'tempoStretchAlgorithm', oneOf(raw.tempoStretchAlgorithm, ['wsola', 'signalsmith'] as const));
  assign(settings, 'masterVolume', percentOf(raw.masterVolume));
  assign(settings, 'keyVolume', percentOf(raw.keyVolume));
  assign(settings, 'bgmVolume', percentOf(raw.bgmVolume));
}

/** Picks the settings stored as numbers, strings, lists and nested objects that need their own checks. */
function pickStructuredSettings(raw: Record<string, unknown>, settings: Partial<OptionSettings>): void {
  if (typeof raw.tempoPercent === 'number' && Number.isFinite(raw.tempoPercent)) {
    settings.tempoPercent = parseStoredPlayTempoSettings(
      JSON.stringify({ tempoPercent: raw.tempoPercent }),
    ).tempoPercent;
  }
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

/** The settings that name a judge ruleset, by itself or as an option value's source (`dx:BATTLE`). */
const RULESET_SETTINGS = [
  'judgeRuleset',
  'gauge',
  'gauge2P',
  'practiceGauge',
  'random1P',
  'random2P',
  'battleMode',
] as const satisfies readonly (keyof OptionSettings)[];

/** The document with an earlier ruleset id read as today's; the next save writes today's (ADR 0067). */
function renameStoredRulesets(stored: Record<string, unknown>): Record<string, unknown> {
  const raw = { ...stored };
  for (const key of RULESET_SETTINGS) {
    const value = raw[key];
    if (typeof value === 'string') raw[key] = renameLegacyRuleset(value);
  }
  return raw;
}

function pickSettings(stored: Record<string, unknown>): Partial<OptionSettings> {
  const raw = renameStoredRulesets(stored);
  const settings: Partial<OptionSettings> = {};
  // The settings this document was saved with default to LR2 rules, as a fresh visit does.
  const storedRuleset: RulesetId = isRulesetId(raw.judgeRuleset) ? raw.judgeRuleset : 'lr2';
  pickAppSettings(raw, settings);
  pickPlayOptionSettings(raw, settings, storedRuleset);
  pickControlAndDisplaySettings(raw, settings, storedRuleset);
  pickStructuredSettings(raw, settings);
  return settings;
}

/** The saved document, or nothing when this browser has never written one. */
export function readStoredOptionSettings(
  storage: Pick<Storage, 'getItem'> | undefined,
): OptionSettingsDocument | undefined {
  try {
    const own = parseOptionSettingsDocument(storage?.getItem(libraryKey(OPTION_SETTINGS_STORAGE_KEY)));
    if (own || !currentLibraryOwner()) return own;
    // Retain the device's controls on first use. Unattributed favourites stay in the original document.
    const previous = parseOptionSettingsDocument(storage?.getItem(OPTION_SETTINGS_STORAGE_KEY));
    if (!previous || previous.deleted) return undefined;
    delete previous.settings.favorites;
    if (!storage || !mayImportDeviceSources(storage)) removeSources(previous);
    return { ...previous, updatedAt: 0 };
  } catch {
    return undefined;
  }
}

/** Whether any of the older per-setting keys is present, so the first visit after this change can upload them. */
export function hasLegacyOptionSettings(storage: Pick<Storage, 'getItem'> | undefined): boolean {
  try {
    return (
      LEGACY_KEYS.some((key) => storage?.getItem(key) != null) ||
      readSourceSetting(storage, COURSE_TABLE_URLS_STORAGE_KEY, 'courseTableURLs') !== null ||
      readSourceSetting(storage, REMOVED_DEFAULT_COURSE_TABLE_URLS_STORAGE_KEY, 'removedDefaultCourseTableURLs') !==
        null ||
      readSourceSetting(storage, BEMUSE_SERVER_URLS_STORAGE_KEY, 'bemuseServerURLs') !== null ||
      readSourceSetting(storage, EXTERNAL_SOURCES_STORAGE_KEY, 'externalSources') !== null
    );
  } catch {
    return false;
  }
}

/** A document made from the keys this app used to write one by one. `updatedAt` is the moment of the migration. */
export function optionSettingsFromLegacy(
  storage: Pick<Storage, 'getItem'> | undefined,
  updatedAt: number,
): OptionSettingsDocument {
  const settings: Partial<OptionSettings> = {};
  const volumes = readJSON(storage, VOLUME_KEY);
  if (typeof volumes === 'object' && volumes !== null) {
    const raw = volumes as { masterVolume?: unknown; keyVolume?: unknown; bgmVolume?: unknown; muted?: unknown };
    assign(settings, 'masterVolume', percentOf(raw.masterVolume));
    assign(settings, 'keyVolume', percentOf(raw.keyVolume));
    assign(settings, 'bgmVolume', percentOf(raw.bgmVolume));
    assign(settings, 'muted', booleanOf(raw.muted));
  }
  if (storage?.getItem(PLAY_IN_SILENT_MODE_STORAGE_KEY) != null) {
    settings.playInSilentMode = parseStoredPlayInSilentMode(storage.getItem(PLAY_IN_SILENT_MODE_STORAGE_KEY));
  }
  if (storage?.getItem(PLAY_TEMPO_STORAGE_KEY) != null)
    Object.assign(settings, parseStoredPlayTempoSettings(storage.getItem(PLAY_TEMPO_STORAGE_KEY)));
  if (storage?.getItem(REPLAY_VIEW_STORAGE_KEY) != null)
    settings.replayView = parseStoredReplayView(storage.getItem(REPLAY_VIEW_STORAGE_KEY));
  if (storage?.getItem(HI_SPEED_STORAGE_KEY) != null)
    settings.hiSpeed = parseStoredHiSpeed(storage.getItem(HI_SPEED_STORAGE_KEY));
  const skin = storage?.getItem(BUILT_IN_SKIN_KEY);
  if (skin) settings.builtInSkin = skin;
  const effects = oneOf(storage?.getItem(SKIN_EFFECTS_KEY), SKIN_EFFECTS);
  if (effects) settings.skinEffects = effects;
  const resolution = parseStoredRenderResolution(storage?.getItem(RENDER_RESOLUTION_STORAGE_KEY) ?? null);
  if (storage?.getItem(RENDER_RESOLUTION_STORAGE_KEY) != null && resolution !== undefined)
    settings.renderResolution = resolution;
  const layout = oneOf(storage?.getItem(PLAY_LAYOUT_KEY), PLAY_LAYOUTS);
  if (layout) settings.playLayout = layout;
  const recording = storage?.getItem(RECORDING_FORMAT_KEY);
  if (recording && recordingFormatKey(parseRecordingFormatKey(recording)) === recording)
    settings.recordingFormat = recording;
  const workers = Number(storage?.getItem(WORKER_COUNT_STORAGE_KEY));
  if (Number.isInteger(workers) && workers >= 1) settings.workerCount = workers;
  const tuning = storage?.getItem(COMPRESSOR_TUNING_KEY);
  if (tuning != null) settings.compressorTuning = parseCompressorTunings(tuning);
  const skinSettings = parseStoredSkinSettings(storage?.getItem(SKIN_SETTINGS_KEY));
  if (skinSettings.size > 0) settings.skinSettings = Object.fromEntries(skinSettings);
  if (readSourceSetting(storage, COURSE_TABLE_URLS_STORAGE_KEY, 'courseTableURLs') != null) {
    settings.courseTableURLs = parseStoredCourseTableURLs(
      readSourceSetting(storage, COURSE_TABLE_URLS_STORAGE_KEY, 'courseTableURLs'),
    );
  }
  if (
    readSourceSetting(storage, REMOVED_DEFAULT_COURSE_TABLE_URLS_STORAGE_KEY, 'removedDefaultCourseTableURLs') != null
  ) {
    settings.removedDefaultCourseTableURLs = parseStoredCourseTableURLs(
      readSourceSetting(storage, REMOVED_DEFAULT_COURSE_TABLE_URLS_STORAGE_KEY, 'removedDefaultCourseTableURLs'),
    );
  }
  if (readSourceSetting(storage, BEMUSE_SERVER_URLS_STORAGE_KEY, 'bemuseServerURLs') != null) {
    settings.bemuseServerURLs = readStoredBemuseServerURLs(storage);
  }
  if (readSourceSetting(storage, EXTERNAL_SOURCES_STORAGE_KEY, 'externalSources') != null) {
    settings.externalSources = readStoredExternalSources(storage);
  }
  if (storage?.getItem(libraryKey(FAVORITES_STORAGE_KEY)) != null) settings.favorites = readStoredFavorites(storage);
  return { version: DOCUMENT_VERSION, updatedAt, settings };
}

function readJSON(storage: Pick<Storage, 'getItem'> | undefined, key: string): unknown {
  const raw = storage?.getItem(key);
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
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
  /** The select screen's favourites; `pickSettings` copies them, and leaves them out when there are none. */
  favorites?: BrowseFavorites;
  workerCount: number;
  updatedAt?: number;
}

/** The live Options dialog, plus the settings kept beside it, as one document. */
export function captureOptionSettings(state: PlayerGUIState, extras: OptionSettingsExtras): OptionSettingsDocument {
  const settings: Partial<OptionSettings> = {
    autoPlay: state.autoPlay,
    autoPauseOnBlur: state.autoPauseOnBlur,
    showFPS: state.showFPS,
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
  return { version: DOCUMENT_VERSION, updatedAt: extras.updatedAt ?? Date.now(), settings: pickSettings(settings) };
}

/** Writes the document and the older keys the rest of the app still reads at boot. */
export function writeOptionSettings(document: OptionSettingsDocument, storage: StorageLike | undefined): void {
  if (!storage) return;
  if (currentLibraryOwner() === UNVERIFIED_OWNER) {
    document = { ...document, settings: { ...document.settings } };
    delete document.settings.favorites;
    removeSources(document);
  }
  const { settings } = document;
  try {
    storage.setItem(libraryKey(OPTION_SETTINGS_STORAGE_KEY), JSON.stringify(document));
    writeVolumes(storage, settings);
    if (settings.playInSilentMode !== undefined) {
      storage.setItem(PLAY_IN_SILENT_MODE_STORAGE_KEY, serializePlayInSilentMode(settings.playInSilentMode));
    }
    if (
      settings.tempoEnabled !== undefined ||
      settings.tempoPercent !== undefined ||
      settings.tempoPitchMode ||
      settings.tempoStretchAlgorithm
    ) {
      storage.setItem(
        PLAY_TEMPO_STORAGE_KEY,
        JSON.stringify({
          tempoEnabled: settings.tempoEnabled === true,
          tempoPercent: settings.tempoPercent ?? 0,
          tempoPitchMode: settings.tempoPitchMode ?? 'pitch',
          tempoStretchAlgorithm: settings.tempoStretchAlgorithm ?? 'wsola',
        }),
      );
    }
    if (settings.replayView) storage.setItem(REPLAY_VIEW_STORAGE_KEY, JSON.stringify(settings.replayView));
    if (settings.hiSpeed !== undefined) storage.setItem(HI_SPEED_STORAGE_KEY, String(settings.hiSpeed));
    if (settings.builtInSkin) storage.setItem(BUILT_IN_SKIN_KEY, settings.builtInSkin);
    if (settings.skinEffects) storage.setItem(SKIN_EFFECTS_KEY, settings.skinEffects);
    if (settings.renderResolution !== undefined)
      storage.setItem(RENDER_RESOLUTION_STORAGE_KEY, String(settings.renderResolution));
    if (settings.playLayout) storage.setItem(PLAY_LAYOUT_KEY, settings.playLayout);
    if (settings.renderer) storage.setItem(RENDERER_KEY, settings.renderer);
    if (settings.recordingFormat) storage.setItem(RECORDING_FORMAT_KEY, settings.recordingFormat);
    if (settings.workerCount !== undefined) storage.setItem(WORKER_COUNT_STORAGE_KEY, String(settings.workerCount));
    if (settings.compressorTuning) storage.setItem(COMPRESSOR_TUNING_KEY, JSON.stringify(settings.compressorTuning));
    if (settings.skinSettings) {
      storage.setItem(SKIN_SETTINGS_KEY, serializeStoredSkinSettings(new Map(Object.entries(settings.skinSettings))));
    }
    if (settings.courseTableURLs)
      storage.setItem(libraryKey(COURSE_TABLE_URLS_STORAGE_KEY), JSON.stringify(settings.courseTableURLs));
    // Older clients send the table list without removal metadata. The previous list's
    // removals must not hide tables restored by the incoming list.
    if (settings.courseTableURLs || settings.removedDefaultCourseTableURLs) {
      storage.setItem(
        libraryKey(REMOVED_DEFAULT_COURSE_TABLE_URLS_STORAGE_KEY),
        JSON.stringify(settings.removedDefaultCourseTableURLs ?? []),
      );
    }
    if (settings.bemuseServerURLs)
      storage.setItem(libraryKey(BEMUSE_SERVER_URLS_STORAGE_KEY), JSON.stringify(settings.bemuseServerURLs));
    if (settings.externalSources) {
      storage.setItem(libraryKey(EXTERNAL_SOURCES_STORAGE_KEY), JSON.stringify(settings.externalSources));
    }
    if (settings.favorites) storage.setItem(libraryKey(FAVORITES_STORAGE_KEY), JSON.stringify(settings.favorites));
  } catch {
    // Blocked or full storage: the visit still has the values in memory.
  }
}

function writeVolumes(storage: StorageLike, settings: Partial<OptionSettings>): void {
  if (
    settings.masterVolume === undefined &&
    settings.keyVolume === undefined &&
    settings.bgmVolume === undefined &&
    settings.muted === undefined
  ) {
    return;
  }
  storage.setItem(
    VOLUME_KEY,
    JSON.stringify({
      masterVolume: settings.masterVolume ?? 100,
      muted: settings.muted === true,
      keyVolume: settings.keyVolume ?? 100,
      bgmVolume: settings.bgmVolume ?? 100,
    }),
  );
}
