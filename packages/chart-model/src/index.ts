export { readConditionalReversalPaths, conditionalReversalPaths } from './conditional-reversals.ts';
export {
  MAX_COMPACT_GENERIC_KEYS,
  MAX_GENERIC_BMSON_KEYS,
  resolveGenericBmsonKeyCount,
  type GenericBmsonPlayVariant,
} from './generic-bmson.ts';

export {
  BMSON_MODE_HINT_LAYOUTS,
  PLAY_MODE_LAYOUTS,
  findPlayModeLane,
  getPlayModeLayouts,
  resolveBmsonModeHintLayout,
  resolveLaneSide,
  resolvePlayLaneChannels,
  type BmsonModeHint,
  type BmsonModeHintLayout,
  type PlayFreeZone,
  type PlayKeyTone,
  type PlayLane,
  type PlayLaneChannels,
  type PlayLaneKind,
  type PlayModeLayout,
  type PlayModeLayoutId,
  type PlaySide,
} from './play-modes.ts';

export {
  collectConditionalBranches,
  collectUndrawnControlFlow,
  drawRandomOutcomes,
  evaluateControlFlow,
  hasConditionalBlock,
  hasControlFlow,
  type ActiveControlFlowEntry,
  type ConditionalBranchLines,
  type ControlFlowSource,
  type RandomDraw,
  type RandomDrawCommand,
  type RandomDraws,
  type UndrawnControlFlow,
} from './control-flow.ts';
export {
  evaluateConditionalCondition,
  findConditionalDefaultBranch,
  parseConditionalCondition,
  selectConditionalBranch,
  type ConditionalBlock,
  type ConditionalBranch,
  type ConditionalCondition,
  type ConditionalOperator,
  type ConditionalPlayState,
  type ConditionalVariable,
} from './conditional.ts';
export { settleConditionalTiming } from './conditional-timing.ts';

export {
  createTimingBuildContext,
  createTimingResolver,
  createTimingResolverWithContext,
  firesBeforeTempoReversal,
  isReversingBPMEvent,
  mirrorBeatAtTempoReversal,
  resolveExtendedBPM,
  type StopPoint,
  type TempoPoint,
  type TempoReversalPoint,
  type TimingBuildContext,
  type TimingResolver,
} from './timing.ts';

export {
  collectSampleTriggers,
  collectSampleTriggersWithContext,
  createBmsonSamplePlaybackMap,
  resolveReferencedBmsWAVResources,
  type CollectSampleTriggersOptions,
  type TimedSampleTrigger,
} from './sample-triggers.ts';

export {
  createBeatAtSecondsResolver,
  createBeatAtSecondsResolverFromTimingResolver,
  createBPMTimeline,
  createMeasureBoundariesBeats,
  createMeasureTimeline,
  createScrollTimeline,
  createSpeedTimeline,
  createStopBeatWindows,
  type BPMTimelinePoint,
  type MeasureTimelinePoint,
  type ScrollTimelinePoint,
  type SpeedTimelinePoint,
  type StopBeatWindow,
} from './timelines.ts';

export { countBmsonBarLines, createBmsonLinePulses } from './bmson-bar-lines.ts';

export {
  resolvePoorBGAMode,
  type PoorBGAMode,
  keysOutBGALayerBlack,
  buildBGATimelines,
  buildBmsBGATimeline,
  type BGACue,
  type BGATimelines,
  type BGATimingResolver,
} from './bga.ts';

export {
  DEFAULT_LANDMINE_DAMAGE,
  DEFAULT_LONG_NOTE_MODE,
  isLongNoteMode,
  resolveChartLongNoteMode,
  resolveLandmineDamage,
  resolveLandmineDamageBase,
  type LongNoteMode,
} from './note-rules.ts';

export {
  countScoredNotes,
  detectFootPedal,
  hasFootPedalPath,
  resolveChart,
  resolveChartTotal,
  type ResolveChartOptions,
  type ScoredNoteCount,
  type ResolvedChart,
  type ResolvedJudgeRank,
  type ResolvedTotal,
  type ResolvedVolumeChange,
} from './resolved-chart.ts';

export {
  createMineCoverTest,
  isFreeZoneChannel,
  isCountedNote,
  isHeldLongNote,
  isInvisibleNoteChannel,
  type MineCover,
  type ResolvedChainSound,
  type ResolvedNote,
  type ResolvedNoteKind,
} from './resolved-notes.ts';

export {
  CHART_DOCUMENT_OUTCOME_LIMIT,
  matchChartDocumentOutcome,
  type ChartDocumentOutcomeMatch,
} from './fingerprint-compose.ts';

export {
  canonicalizeFingerprintDocument,
  computeChartFingerprint,
  computeFingerprintOfDocument,
  computePlayFingerprint,
  createChartFingerprintDocument,
  createPlayFingerprintDocument,
  type BeMusicChartFingerprintDocument,
  type BeMusicFingerprintDocument,
  type BeMusicFingerprintOptions,
  type BeMusicPlayFingerprintDocument,
  type FingerprintBranch,
  type FingerprintControlFlowNode,
  type FingerprintDeltaLists,
  type FingerprintHeaderChange,
  type FingerprintJudge,
  type FingerprintLaneModeInputs,
  type FingerprintLength,
  type FingerprintMeasures,
  type FingerprintMine,
  type FingerprintNote,
  type FingerprintOpaqueNode,
  type FingerprintRandomNode,
  type FingerprintTime,
  type FingerprintTimelineEvent,
  type FingerprintTimelineType,
  type FingerprintTotal,
} from './fingerprint.ts';
export { countBeatorajaNote } from './beatoraja-note-count.ts';
export { resolveChartMainBPM, type MainBPMChart } from './main-bpm.ts';
export { canonicalizeJSONValue } from './fingerprint-document.ts';
export { sha256Hex } from '@be-music/shared-utils/hash';

export {
  compareEvents,
  compareLineOrders,
  sortEventsInPlace,
  createBeatResolver,
  eventToBeat,
  getMeasureBeats,
  measureToBeat,
  replacesMeasureLength,
  sortEvents,
  type BeatResolver,
} from './beats.ts';

export {
  isPMSChartPath,
  resolveChartPlayVariant,
  type ChartPlayVariant,
  type ChartPlayVariantInput,
} from './play-variant.ts';

export {
  isBmsBGMVolumeChangeChannel,
  isBMSDynamicVolumeChangeChannel,
  isBMSKeyVolumeChangeChannel,
  isBMSLongNoteChannel,
  isFileOrderChannel,
  isLandmineChannel,
  isPlayableChannel,
  isPlayLaneSoundChannel,
  isSampleTriggerChannel,
  playsAtKeysoundVolume,
  isScrollChannel,
  isStopChannel,
  isTempoChannel,
  mapBMSLongNoteChannelToPlayable,
  parseBMSDynamicVolumeGain,
  parseBPMFrom03Token,
} from './channels.ts';

export { classifyExtensionChannel, isExtensionChannel, type ExtensionChannel } from './extension-channels.ts';
export { parseBMDSoundDefinition, type BMDCurvePoint, type BMDSoundDefinition } from './bmd-sound.ts';
export {
  bmdGateMilliseconds,
  bmdVoiceKey,
  isBMDSoundTempoDependent,
  planBMDSynthesis,
  type BMDSoundRender,
  type BMDSynthesisPlan,
} from './bmd-synthesis.ts';
export {
  createSoundVoiceResolver,
  listAutoPlaySounds,
  listPlayedVolumeChanges,
  type SoundVoiceResolver,
} from './sound-playback.ts';
export { createMIDIFileEvent, midiFileSampleKey, resolveChartMIDIFile, type ChartMIDIFile } from './midi-file.ts';
export {
  chartVideoFileKey,
  needsVideoFrameRate,
  reduceVideoColors,
  resolveChartVideoFile,
  resolveVideoColorDepth,
  resolveVideoFilePlayback,
  resolveVideoFilePosition,
  type ChartVideoFile,
  type VideoColorDepth,
  type VideoFilePlayback,
} from './video-file.ts';
export { resolvePotionRecovery } from './potion-dummy-notes.ts';
export {
  detectBGAOverflow,
  readBGAOverflowDeclaration,
  resolveBGAOverflow,
  type BGAOverflow,
  type BGAOverflowEvidence,
} from './bga-overflow.ts';
export {
  OPTION_WORDS,
  parseOptionWordDeclaration,
  resolveOptionWordFlags,
  type OptionWordFlags,
  type OptionWordDeclaration,
  type OptionWord,
} from './option-words.ts';

export { resolveBMSSubartist } from './subartist.ts';

export { resolveChartReferenceBPM } from './reference-bpm.ts';
export { buildChartTextTimeline, pickChartText, type ChartTextCue, type ChartTextTimeline } from './chart-text.ts';
export { collectBmsWAVPlaybackModifiers, resolveBmsWAVPlayback, type BmsWAVPlaybackModifiers } from './wav-playback.ts';
export { readLR2ObjectKind, type LR2ObjectKind } from './lr2-channels.ts';
export { wavNameBytePrefixOfText } from './wav-name-bytes.ts';
export {
  keepWAVDeclarations,
  listWAVDeclarations,
  mergeBranchWAVDeclarations,
  type WAVDeclaration,
} from './wav-lines.ts';
export {
  buildBGAOpacityTimelines,
  pickBGAOpacity,
  pickBGATint,
  type BGAOpacityCue,
  type BGAOpacityTimelines,
} from './bga-opacity.ts';

export {
  collectBMSExWAVVolumeMultipliers,
  collectBmsWAVCmdVolumeMultipliers,
  collectBmsWAVVolumeMultipliers,
  exWAVVolumeMillibelsToLinearGain,
  parseBMSExWAV,
  parseBmsWAVCmd,
  resolveBmsExWAVDeclarations,
  resolveBmsWAVResources,
  usesMonophonicWAVPlayback,
  volWAVToLinearGain,
  wavCmdVolumePercentToLinearGain,
  type BMSExWAV,
  type BmsWAVCmdEntry,
  type BmsWAVCmdParam,
} from './wav-directives.ts';

export {
  parseBmsARGB,
  parseBmsBGA,
  parseBMSExBMP,
  type BmsARGB,
  type BMSExBMP,
  type BMSSubRegionBGA,
} from './bmp-directives.ts';

export {
  collectLNOBJEndEvents,
  createLaneRoleReader,
  resolveBMSLongNotes,
  resolveLNOBJLongNotes,
  type BMSLongNote,
  type BMSLongNoteResolution,
  type LNOBJLongNoteResolution,
  type ResolveBMSLongNotesOptions,
} from './long-notes.ts';
export { pairLaneObjects, type LaneSpot, type LaneRole, type LanePairs } from './lane-pairs.ts';

export { applyBMSColorKey, resolveBMSExBMPColorKey } from './bga-color-key.ts';

export {
  parseBMSKeyBoundBGA,
  buildKeyBoundBGATimeline,
  pickKeyBoundBGAFrame,
  type BMSKeyBoundBGA,
  type KeyBoundBGACue,
} from './key-bound-bga.ts';

export {
  buildBmsonBGAEventTimeline,
  pickBmsonBGASequenceFrame,
  type BmsonBGAEventCue,
  type ResolvedBmsonBGASequence,
  type ResolvedBmsonBGASequenceFrame,
} from './bmson-bga-sequences.ts';

export { buildChartOptionTimeline, type ChartOptionCue, type ChartOptionTimeline } from './chart-options.ts';
export {
  CHART_GAME_LEVELS,
  CHART_GAUGE_EXTRAS,
  compileChartGaugeOptions,
  isChartGaugeOptionDeclaration,
  parseChartGaugeOption,
  type ChartGameLevel,
  type ChartGaugeExtra,
  type ChartGaugeOptions,
} from './chart-gauge-options.ts';
export {
  CHART_JUDGE_MODIFIERS,
  CHART_PLAY_OPTION_PROGRAM_VERSION,
  CHART_NOTES_OPTIONS,
  CHART_RANDOM_OPTIONS,
  compileChartPlayOptions,
  hasChartPlayOptions,
  isChartPlayOptionDeclaration,
  parseChartPlayOption,
  playerChartPlayOptionsOf,
  withPlayerChartPlayOptions,
  type ChartJudgeModifier,
  type ChartNotesOption,
  type ChartPlayOptionProgram,
  type ChartPlayOptions,
  type ChartRandomOption,
  type PlayerChartPlayOptions,
} from './chart-play-options.ts';
export {
  CHART_OPTION_PROGRAM_VERSION,
  compileChartOptions,
  resolveChartOptionsAt,
  type ChartOptionState,
  type ChartOptionStateCue,
  type ChartOptionProgram,
  type ChartOptionDiagnostic,
  type CompiledChartOptions,
} from './chart-option-program.ts';
export {
  CHART_CHANGE_HS_OPTIONS,
  CHART_CRAZY_SIZE_OPTIONS,
  CHART_CRAZY_WAVE_OPTIONS,
  CHART_HIDDEN_FADE,
  CHART_HIDDEN_OPTIONS,
  CHART_VISUAL_OPTION_FIELDS,
  hasChartVisualOptions,
  isChartVisualOptionValue,
  parseChartVisualOption,
  resolveChartChangeHSProgress,
  resolveChartCrazyScale,
  resolveChartCrazyXOffset,
  resolveChartHiddenAlpha,
  resolveChartNoteVisual,
  type ChartChangeHSOption,
  type ChartCrazySizeOption,
  type ChartCrazyWaveOption,
  type ChartHiddenOption,
  type ChartNoteVisual,
  type ChartNoteVisualInput,
  type ChartVisualOptionField,
  type ChartVisualOptionFields,
  type ChartVisualOptionPatch,
} from './chart-option-visual.ts';
export { chartVisualHash01 } from './chart-option-hash.ts';
export {
  CHART_CRAZY_CLONE_OPTIONS,
  CHART_CRAZY_COLOR_OPTIONS,
  CHART_CRAZY_DARK_OPTIONS,
  CHART_CRAZY_JUDGE_OPTIONS,
  CHART_CRAZY_LINE_OPTIONS,
  CHART_CRAZY_REVERSE_OPTIONS,
  CHART_CRAZY_SPIN_OPTIONS,
  CHART_PLAYFIELD_IDENTITY,
  hasChartPlayfieldVisual,
  resolveChartCrazyClones,
  resolveChartCrazyRotation,
  resolveChartCrazyTint,
  resolveChartCrazyWaveScale,
  resolveChartCrazyYProgress,
  resolveChartLineLift,
  resolveChartPlayfieldVisual,
  type ChartCrazyCloneOption,
  type ChartCrazyColorOption,
  type ChartCrazyDarkOption,
  type ChartCrazyJudgeOption,
  type ChartCrazyLineOption,
  type ChartCrazyNoteInput,
  type ChartCrazyOptionField,
  type ChartCrazyOptionFields,
  type ChartCrazyReverseOption,
  type ChartCrazySpinOption,
  type ChartNoteClone,
  type ChartPlayfieldVisual,
} from './chart-option-crazy.ts';
export { resolveChartLegacyOptionAlias } from './chart-option-legacy.ts';

export {
  easeLRXBGA,
  LRX_BGA_HEIGHT,
  LRX_BGA_WIDTH,
  resolveLRXBGAProgram,
  sampleLRXBGA,
  type LRXBGANode,
  type LRXBGAProgram,
  type LRXBGASprite,
} from './lrx-bga.ts';
export { LRX_PLAY_END_TAIL_SECONDS, resolveLRXPlayEndSeconds } from './lrx-play-end.ts';
export {
  chartAssetCandidatesInFolder,
  chartAssetLookupFolders,
  chartAudioFallbackPaths,
  chartAudioPathsInFolder,
  chartImageFallbackPaths,
  chartStillImageFallbackPaths,
  isChartVideoPath,
  joinChartPathWAVPrefix,
  resolveChartAssetKey,
  resolveChartAudioKey,
  resolveChartBGAKey,
  type ChartAssetLookup,
} from './asset-resolution.ts';
export {
  openChartFolder,
  type ChartFolder,
  type FindChartFileOptions,
  type FindChartSoundOptions,
} from './node-chart-folder.ts';
