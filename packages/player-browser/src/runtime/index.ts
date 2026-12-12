/**
 * Barrel for the `@be-music/player-browser/audio` entry: how the player sounds outside the play loop. The audio service
 * (one system AudioContext for the BGM, cues, jingles, chart preview and skin sounds, and the per-play graphs; ADR 0007),
 * the audio bus with its compressor parameters, the master volume, the platform audio session, and the chart preview
 * engine the service drives.
 *
 * The lower-level runtime helpers (engine driver, web-audio session, web-input runtime, web-ui runtime, the play's
 * audio graph) stay internal: they back the audio service and the play session but aren't part of the public contract.
 */
export * from './audio-bus.ts';
// Output latency: a host reads the live value to show it (`createOutputLatencySampler` averages the readings).
export {
  createOutputLatencySampler,
  readOutputLatencySeconds,
  type OutputLatencyCompensation,
  type OutputLatencySampler,
  type OutputLatencySource,
} from './output-latency.ts';
export * from './audio-service.ts';
// Whether the browser decodes a codec a Registry release may deliver its keysounds in.
export { canDecodeOggOpus, type AudioProbeDecoder } from './codec-probe.ts';
// The buffer a play's own context renders through (`PlaySessionOptions.audioOutputBuffer`).
export type { AudioOutputBuffer, PlayAudioGraphOptions } from './play-audio-graph.ts';
// The decoded samples of the chart played last (`AudioService.chartSamples`).
export type {
  CachedChartSample,
  ChartSampleCache,
  ChartSampleCacheKey,
  ChartSampleLease,
} from './chart-sample-cache.ts';
// The developer latency probe (`?latency-probe` in the web player): the host turns it on and reads what it recorded.
export {
  enableLatencyProbe,
  getLatencyProbe,
  latencyProbeClockCSV,
  latencyProbeCSV,
  summarizeLatencyPresses,
  type LatencyProbe,
  type LatencyProbeClockSample,
  type LatencyProbePress,
  type LatencyProbeSummary,
  type LatencyStatistics,
} from './latency-probe.ts';
export * from './master-volume.ts';
// Where loudness measurements are kept across plays (`PlaySessionOptions.loudnessNormalization`).
export {
  configureLoudnessMeasurementStore,
  type LoudnessCacheRecord,
  type LoudnessMeasurementStore,
} from './loudness-cache.ts';
// The range of `PlaySessionOptions.loudnessOffsetDb`, for a settings UI.
export { LOUDNESS_OFFSET_MAX_DB } from './loudness.ts';
// The platform audio session (`navigator.audioSession`) — distinct from the internal engine `WebAudioSession` noted above.
export * from './system-audio-session.ts';

// The chart preview the audio service plays on the select screen (`AudioService.preview`).
export {
  CHART_PREVIEW_STOP_FADE_OUT_SECONDS,
  ChartPreviewEngine,
  DEFAULT_CHART_PREVIEW_FALLBACK_DURATION_SECONDS,
  LR2_PREVIEW_FOCUS_DELAY_MS,
  type ChartPreviewEngineOptions,
  type ChartPreviewTarget,
  type ChartPreviewWindow,
} from '../chart/preview.ts';
