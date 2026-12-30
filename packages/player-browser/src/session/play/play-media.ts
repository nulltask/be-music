import type { WebAudioSessionSlicePlayback } from '../../runtime/web-audio-session.ts';
/**
 * Media preparation for a play on the built-in and LR2 play screens (`PlaySession`): the play's AudioContext,
 * audio bus and analyser, the decoded (and, for keep pitch, stretched) samples, the NONSTOP stage mixer and the
 * `WebAudioSession` the engine plays through; the BGA textures and videos; and the audio graph's teardown, which a
 * play that ended naturally delays so its last samples ring out.
 *
 * The functions read and write the play's state through {@link PlayMediaContext}; the play session passes itself.
 */

import {
  buildKeyBoundBGATimeline,
  resolveLRXBGAProgram,
  type BGAOverflow,
  type KeyBoundBGACue,
  type ResolvedChart,
  type TimedSampleTrigger,
  type TimingResolver,
} from '@be-music/chart-model';
import { resolvePlayBGAOverflow } from '../../chart/bga-overflow.ts';
import type { BeMusicEvent, BeMusicJSON } from '@be-music/chart-source';
import { resolveJudgeTimingAutoAdjust } from '@be-music/player-engine/display';
import type { NoteInPlay } from '@be-music/player-engine/display';
import type { Texture } from 'pixi.js';
import { loadBMDSynthSamples } from '../../chart/bmd-synthesis.ts';
import { loadMIDIFiles, planMIDIFiles } from '../../chart/midi-file.ts';
import { loadPlaySamples, playSampleRemoteBytes, type PlaySampleWindow } from '../../chart/play-audio.ts';
import type { PreparedPlaybackChartData } from '@be-music/player-engine';
import {
  collectPlayVideoFiles,
  loadPlayBGA,
  playBGARemoteBytes,
  releaseVideo,
  type PlayBGAVideo,
} from '../../chart/play-bga.ts';
import { LRX_POOR_SECONDS, LRXBGACompositor } from '../../media/lrx-bga-compositor.ts';
import type { PlayerUIFramePayload } from '@be-music/player-engine/signals';
import type { LibraryChart } from '@be-music/player-scene-model';
import type { BrowserAssetSource } from '../../collection/types.ts';
import { AudioAnalyzer } from '../../runtime/audio-analysis.ts';
import type {
  AudioBusChannel,
  AudioBusHandle,
  CompressorEngine,
  CompressorMode,
  CompressorParams,
  TunableCompressor,
} from '../../runtime/audio-bus.ts';
import type { AudioService, PlayAudioHandle } from '../../runtime/audio-service.ts';
import type { GuideSound } from '@be-music/player-engine';
import type { SystemSound } from '@be-music/player-scene-model';
import { createNonstopStageMixer, type NonstopStageMixer } from '../../runtime/nonstop-audio.ts';
import { closePlayAudioGraph, createPlayAudioGraph } from '../../runtime/play-audio-graph.ts';
import { chartToElapsedSeconds, resolveSamplePlaybackRate, stretchSlicePlayback } from '../../runtime/play-tempo.ts';
import {
  createWebAudioSession,
  decodedSampleKey,
  type WebAudioMIDIFile,
  type WebAudioSession,
} from '../../runtime/web-audio-session.ts';
import { buildBGATimeline, clipBGACuesToWindow, type BGACue } from '../../chart/bga-timeline.ts';
import type { PlayDisposeOptions, PlaySessionOptions } from './play-options.ts';
import { resolveGameplayAudioTailCleanupDelayMs } from './result-delay.ts';

/** The play state the media preparation reads and fills: the play session's fields of these names. */
export interface PlayMediaContext {
  readonly options: Readonly<
    Pick<
      PlaySessionOptions,
      | 'audioCompressor'
      | 'audioCompressorMode'
      | 'audioCompressorStages'
      | 'audioOutputBuffer'
      | 'loudnessNormalization'
      | 'loudnessOffsetDb'
      | 'loudnessAnalysisWaitMs'
      | 'onLoudnessAnalysis'
      | 'tempoPitchMode'
      | 'tempoStretchAlgorithm'
      | 'nonstop'
      | 'bgaTranscodeMaxLongEdgePx'
      | 'bgaTranscodeUseWebCodecs'
      | 'bgaTranscodeQuality'
      | 'audio'
      | 'judgeTimingAutoAdjust'
      | 'replay'
      | 'guideSounds'
      | 'practiceRange'
    >
  >;
  readonly chart: LibraryChart | undefined;
  readonly source: BrowserAssetSource | undefined;
  readonly resolvedChart: BeMusicJSON | undefined;
  readonly conditionalChart?: BeMusicJSON;
  /** The chart the engine plays (`prepareChart`), prepared before the samples decode. */
  readonly preparedChart:
    | Pick<
        PreparedPlaybackChartData,
        | 'resolvedChart'
        | 'defaultChart'
        | 'everyBranch'
        | 'conditionalTimeline'
        | 'practicePlayStartSeconds'
        | 'totalSeconds'
      >
    | undefined;
  readonly disposed: boolean;
  readonly paused: boolean;
  readonly tempo: number;
  /** Chart seconds per second of play: {@link tempo} times the speed the chart itself sets (`#OPTION`). */
  readonly playbackTempo: number;
  audioContext: AudioContext | undefined;
  audioBus: AudioBusHandle | undefined;
  audioAnalyzer: AudioAnalyzer | undefined;
  /** The play's graph as the host's audio service opened it (`options.audio`); undefined when the play made its own. */
  playAudio: PlayAudioHandle | undefined;
  audioCompressorMode: CompressorMode;
  readonly audioCompressorEngine: CompressorEngine;
  readonly audioCompressorParams: Partial<Record<TunableCompressor, Partial<CompressorParams>>>;
  readonly audioVolumes: Record<AudioBusChannel, number>;
  webAudioSession: WebAudioSession | undefined;
  nonstopMixer: NonstopStageMixer | undefined;
  readonly decodedSamples: Map<string, AudioBuffer>;
  readonly wavCmdVolumeMultipliers: Map<string, number>;
  bmsonSlicePlayback: Map<BeMusicEvent, WebAudioSessionSlicePlayback> | undefined;
  synthesizedSamples: Map<BeMusicEvent, AudioBuffer> | undefined;
  midiFiles: readonly WebAudioMIDIFile[];
  readonly hasBGA: boolean;
  /** Set by {@link prepareBGA}: the chart names a BGA, but none of its images or videos loaded. */
  bgaMissing: boolean;
  readonly bgaTimeline: { base: BGACue[]; layer: BGACue[]; layer2?: BGACue[]; poor: BGACue[] };
  readonly poorBGAFallbackKey: string | undefined;
  readonly bgaTextures: Map<string, Texture>;
  readonly bgaLayerTextures: Map<string, Texture>;
  readonly bgaVideos: Map<string, PlayBGAVideo>;
  readonly bgaSubRegionOrigins: Map<string, { x: number; y: number }>;
  /** Set by {@link prepareBGA}: KaleidBeat's BGA overflow, when the chart's BGA spills out of its frame. */
  bgaOverflow: BGAOverflow | undefined;
  readonly timingResolver: TimingResolver | undefined;
  readonly engineFrame: Readonly<PlayerUIFramePayload> | undefined;
  readonly lastPoorAt: number;
  playClock(): number;
  /** Set once the BGA images are loaded, for an LRX chart whose BGA only the compositor can draw. */
  lrxBGA: LRXBGACompositor | undefined;
  /** Uploads `textures` to the GPU now (Pixi's `PrepareSystem`), so the first frame that draws them does not stall. */
  preparePixiUpload(textures: Iterable<Texture | undefined>): Promise<void>;
}

/**
 * Whether a play runs LR2's SILENT automatic judge timing, which loads no chart keysounds, BGM or BGA (OpenLR2
 * `LR2f.cpp` 24346-24349): the selected mode, or the mode a replay recorded.
 */
export function isSilentJudgeTimingPlay(
  options: Readonly<Pick<PlaySessionOptions, 'judgeTimingAutoAdjust' | 'replay'>>,
): boolean {
  const mode =
    options.replay !== undefined
      ? resolveJudgeTimingAutoAdjust(options.replay.play.options?.judgeTimingAutoAdjust)
      : options.judgeTimingAutoAdjust;
  return mode === 'LR2-SILENT';
}

/** Opens the play's audio graph ({@link openPlayAudio}) and decodes its samples into it ({@link decodePlayAudio}). */
export async function prepareAudio(ctx: PlayMediaContext): Promise<void> {
  if (openPlayAudio(ctx)) await decodePlayAudio(ctx);
}

/**
 * Opens the play's AudioContext and bus, synchronously, so the play has them before its samples decode. False when
 * the play has no chart or source to sound.
 */
export function openPlayAudio(ctx: PlayMediaContext): boolean {
  if (!ctx.source || !ctx.chart) {
    return false;
  }
  // Build the audio bus. See `audio-bus.ts` for the full architecture; in short:
  //
  // key sources → keyMixer → keyComp ↘ masterComp → makeup → destination ('split') BGM sources → bgmMixer → bgmComp ↗
  //
  // 'legacy' collapses both buses onto a single compressor; 'off' bypasses every compressor stage. Sample sources
  // always feed `keyMixer` / `bgmMixer`, never directly to the destination, so a mode switch never has to reconnect
  // in-flight `BufferSourceNode`s — important because hundreds of one-shots come and go per second on dense charts.
  ctx.audioCompressorMode = ctx.options.audioCompressorMode ?? 'split';
  const initialMode: CompressorMode = ctx.options.audioCompressor === false ? 'off' : ctx.audioCompressorMode;
  // Use the control-flow-resolved chart so #IF-gated #WAVxx declarations match the chosen #RANDOM branch.
  const chart = ctx.resolvedChart ?? ctx.chart.chart;
  // The AudioContext, the bus and `#VOLWAV` are built by the audio layer (`runtime/play-audio-graph.ts`), and the
  // samples decoded into them (`chart/play-audio.ts`). With the host's audio service the play opens them through it
  // (`openPlayGraph`, ADR 0007), which taps the bus for the analyser and owns the context's teardown.
  const busOptions = {
    initialStages: ctx.options.audioCompressorStages,
    initialEngine: ctx.audioCompressorEngine,
    initialVolumes: ctx.audioVolumes,
    initialCompressorParams: ctx.audioCompressorParams,
  };
  const audio = ctx.options.audio;
  const graphOptions = { outputBuffer: ctx.options.audioOutputBuffer, isPaused: () => ctx.paused };
  if (audio !== undefined) {
    const handle = audio.openPlayGraph(chart, initialMode, busOptions, { owner: ctx, ...graphOptions });
    ctx.playAudio = handle;
    ctx.audioContext = handle.audioContext;
    ctx.audioBus = handle.audioBus;
    ctx.audioAnalyzer = handle.analyzer;
  } else {
    const graph = createPlayAudioGraph(chart, initialMode, busOptions, graphOptions);
    ctx.audioContext = graph.audioContext;
    ctx.audioBus = graph.audioBus;
    // Audio-reactive skins read the post-mix signal from the bus's analysis tap.
    ctx.audioAnalyzer = new AudioAnalyzer(ctx.audioContext);
    ctx.audioBus.outputNode.connect(ctx.audioAnalyzer.input);
  }
  // No normalization until the play's own analysis settles a gain (`play-loudness.ts`).
  ctx.audioBus.setNormalizationGain(1);
  return true;
}

/** Decodes the chart's samples into the graph {@link openPlayAudio} opened, then builds the play's audio session. */
export async function decodePlayAudio(
  ctx: PlayMediaContext,
  onDecodeProgress?: (fraction: number) => void,
  onStretchProgress?: (fraction: number) => void,
): Promise<void> {
  if (!ctx.source || !ctx.chart || !ctx.audioContext || !ctx.preparedChart) return;
  const chart = ctx.resolvedChart ?? ctx.chart.chart;
  const resolvedChart = chartSoundsToLoad(ctx.preparedChart);
  const pitchMode = ctx.options.tempoPitchMode ?? 'pitch';
  // Keep pitch: the samples are stretched to the play tempo (times a NONSTOP FIT stage's rate) once, here, and then
  // play at their own pitch. LR2's SILENT loads none: the play runs without its keysounds and BGM. A `#CONDITIONAL` play
  // picks its branches as it runs, so it loads the samples of every one of them, as its images (`practiceBGATimeline`).
  const silent = isSilentJudgeTimingPlay(ctx.options);
  // A SILENT play decodes nothing, so it keeps no other chart's samples either.
  if (silent) ctx.options.audio?.chartSamples.release();
  // A KaleidBeat `.bmd` chart's synthesizer sounds, rendered from a SoundFont. Keep pitch renders them at the play
  // tempo's BPM instead of stretching them, so a gate still ends on its tick. The renders start now, while the
  // browser decodes the samples off the main thread.
  const synthesizing = silent
    ? undefined
    : loadBMDSynthSamples({
        audioContext: ctx.audioContext,
        resolved: resolvedChart,
        keepPitch: pitchMode === 'keep-pitch',
        source: ctx.source,
        chartPath: ctx.chart.chartPath,
        bpmScale: pitchMode === 'keep-pitch' ? ctx.playbackTempo : 1,
        isCancelled: () => ctx.disposed,
      });
  // Awaited below; a failure of the samples first must not leave its rejection unhandled.
  synthesizing?.catch(() => undefined);
  // The chart's `#MIDIFILE`, rendered whole in a worker meanwhile. Keep pitch renders it at the play tempo too. A play
  // without one still says so: the last play's file is let go of.
  const midiPlans = silent
    ? []
    : planMIDIFiles(chart, {
        ...(ctx.options.nonstop !== undefined ? { nonstop: ctx.options.nonstop } : {}),
        ...(pitchMode === 'keep-pitch' ? { keepPitchTempo: ctx.playbackTempo } : {}),
      });
  const renderingMIDI = loadMIDIFiles(midiPlans, {
    audioContext: ctx.audioContext,
    source: ctx.source,
    chartPath: ctx.chart.chartPath,
  });
  renderingMIDI.catch(() => undefined);
  const stretched =
    !silent &&
    (await loadPlaySamples({
      audioContext: ctx.audioContext,
      chart: ctx.conditionalChart ?? chart,
      source: ctx.source,
      chartPath: ctx.chart.chartPath,
      samples: ctx.decodedSamples,
      tempo: ctx.playbackTempo,
      tempoPitchMode: pitchMode,
      tempoStretchAlgorithm: ctx.options.tempoStretchAlgorithm ?? 'signalsmith',
      ...(ctx.options.nonstop !== undefined ? { nonstop: ctx.options.nonstop } : {}),
      ...practiceSampleWindow(ctx),
      isCancelled: () => ctx.disposed,
      onDecodeProgress,
      onStretchProgress,
      // The chart played last keeps its decodes in the audio service, so a quick retry skips decoding them.
      ...(ctx.options.audio !== undefined ? { sampleCache: ctx.options.audio.chartSamples } : {}),
    }));
  ctx.synthesizedSamples = undefined;
  if (synthesizing !== undefined) {
    const synthesized = await synthesizing;
    if (synthesized !== undefined && !ctx.disposed) {
      ctx.synthesizedSamples = synthesized.byEvent;
      // The slot's first sound stands in where a sample is looked up by slot (lengths, the loudness cache's key).
      for (const [definition, buffer] of synthesized.byDefinition) {
        ctx.decodedSamples.set(decodedSampleKey(definition), buffer);
      }
    }
  }
  const midiFiles = await renderingMIDI;
  if (!ctx.disposed) ctx.midiFiles = midiFiles;
  // The compressors' engine is in place before the chart starts, so the delay of the sound never changes mid-play. The
  // worklet module loads while the samples decode; this only waits when it is slower.
  await ctx.audioBus?.ready;
  // GUIDE SE: the sound set's judgment sounds. A SILENT play has no sound of its own, so none of these either.
  const guideSounds = silent
    ? new Map<GuideSound, AudioBuffer>()
    : await decodeGuideSounds(ctx.options.audio, ctx.options.guideSounds);
  // bmson slices index into the stretched samples (a bmson chart has no NONSTOP stages: one rate).
  if (stretched && ctx.bmsonSlicePlayback !== undefined) {
    ctx.bmsonSlicePlayback = stretchSlicePlayback(ctx.bmsonSlicePlayback, ctx.playbackTempo);
  }
  // Build the WebAudioSession now that the sample cache is populated. The session captures the maps by reference
  // (the underlying entries can still grow if asset loading races onto a later tick), and owns every sample
  // playback path from this point on — `playSample` / `playSampleByKey` / `scheduleAutoSamples` all delegate to
  // it. See the field doc for why this beats keeping the audio plumbing inline on the view.
  if (!ctx.disposed && ctx.audioContext && ctx.audioBus) {
    ctx.nonstopMixer?.dispose();
    ctx.nonstopMixer =
      ctx.options.nonstop !== undefined
        ? createNonstopStageMixer(ctx.audioContext, ctx.audioBus.bgmMixer, ctx.options.nonstop, {
            keepPitch: pitchMode === 'keep-pitch',
          })
        : undefined;
    ctx.webAudioSession = createWebAudioSession({
      audioContext: ctx.audioContext,
      audioBus: ctx.audioBus,
      resolvedChart,
      decodedSamples: ctx.decodedSamples,
      wavCmdVolumeMultipliers: ctx.wavCmdVolumeMultipliers,
      bmsonSlicePlayback: ctx.bmsonSlicePlayback,
      ...(ctx.synthesizedSamples !== undefined ? { synthesizedSamples: ctx.synthesizedSamples } : {}),
      midiFiles: ctx.midiFiles,
      ...(ctx.nonstopMixer !== undefined ? { stageMixer: ctx.nonstopMixer } : {}),
      ...(guideSounds.size > 0 ? { guideSounds } : {}),
      playbackRate: samplePlaybackRate(ctx),
    });
  }
}

/** The chart by the sounds of every `#CONDITIONAL` branch: the play loads them before it has picked any. */
function chartSoundsToLoad({
  resolvedChart: { source, timing },
  everyBranch: { sampleTriggers },
}: Pick<PreparedPlaybackChartData, 'resolvedChart' | 'everyBranch'>): Pick<
  ResolvedChart,
  'source' | 'timing' | 'sampleTriggers'
> {
  return { source, timing, sampleTriggers };
}

/**
 * The part of the chart a PRACTICE play of picked bars sounds ({@link LoadPlaySamplesOptions.window}): from where its
 * first round starts to its end, rest bars and long notes kept from before included; `undefined` for any other play,
 * which decodes every sample. The sounds are those of every `#CONDITIONAL` branch, and all of them count as in the range
 * where a branch can change the clock: how long before the play one starts then depends on the branches it takes.
 */
export function practiceSampleWindow(
  ctx: Pick<PlayMediaContext, 'options' | 'preparedChart'>,
): { window: PlaySampleWindow } | undefined {
  const prepared = ctx.preparedChart;
  const range = ctx.options.practiceRange;
  if (ctx.options.replay !== undefined || range?.endMs === undefined || prepared === undefined) return undefined;
  const startSeconds = prepared.practicePlayStartSeconds;
  if (startSeconds === undefined) return undefined;
  const { sampleTriggers } = prepared.everyBranch;
  return {
    window: {
      startSeconds,
      endSeconds: prepared.totalSeconds,
      triggers:
        prepared.conditionalTimeline === undefined
          ? sampleTriggers
          : sampleTriggers.map(({ sampleKey }) => ({ sampleKey, seconds: startSeconds })),
    },
  };
}

/**
 * The BGA cues a play loads the images of: for a PRACTICE play of picked bars, those its window shows
 * ({@link clipBGACuesToWindow}), else every cue.
 */
function practiceBGATimeline(ctx: PlayMediaContext): PlayMediaContext['bgaTimeline'] {
  const window = practiceSampleWindow(ctx)?.window;
  // Preload every candidate asset. Only the selected timeline reaches the renderer.
  if (ctx.conditionalChart && ctx.preparedChart)
    return buildBGATimeline(ctx.conditionalChart, ctx.preparedChart.resolvedChart.timing);
  if (window === undefined) return ctx.bgaTimeline;
  const { base, layer, layer2, poor } = ctx.bgaTimeline;
  return {
    base: clipBGACuesToWindow(base, window),
    layer: clipBGACuesToWindow(layer, window),
    ...(layer2 !== undefined ? { layer2: clipBGACuesToWindow(layer2, window) } : {}),
    poor: clipBGACuesToWindow(poor, window),
  };
}

/** The key-bound BGA to load: a NONSTOP course's own, or that of every branch a `#CONDITIONAL` play can take. */
function keyBoundBGAToLoad(ctx: PlayMediaContext): readonly KeyBoundBGACue[] | undefined {
  if (ctx.conditionalChart && ctx.preparedChart)
    return buildKeyBoundBGATimeline(ctx.conditionalChart, ctx.preparedChart.resolvedChart.timing);
  return ctx.options.nonstop?.keyBoundBGA;
}

/** Every sample's playback rate: the play tempo when it moves the pitch, 1 when the samples were stretched to it. */
export function samplePlaybackRate(ctx: Pick<PlayMediaContext, 'options' | 'tempo' | 'playbackTempo'>): number {
  return resolveSamplePlaybackRate(ctx.options.tempoPitchMode ?? 'pitch', ctx.playbackTempo);
}

/** Whether any BGA image or video loaded into the play's texture and video maps. */
export function hasLoadedBGA(ctx: Pick<PlayMediaContext, 'bgaTextures' | 'bgaLayerTextures' | 'bgaVideos'>): boolean {
  return ctx.bgaTextures.size > 0 || ctx.bgaLayerTextures.size > 0 || ctx.bgaVideos.size > 0;
}

/** What the play downloads before it can start: its samples' bytes and its BGA's, 0 for files on this device. */
export function playRemoteBytes(ctx: PlayMediaContext): { samples: number; bga: number } {
  const chartEntry = ctx.chart;
  const source = ctx.source;
  if (!chartEntry || !source) return { samples: 0, bga: 0 };
  const chart = ctx.resolvedChart ?? chartEntry.chart;
  const chartPath = chartEntry.chartPath;
  return {
    samples: isSilentJudgeTimingPlay(ctx.options)
      ? 0
      : playSampleRemoteBytes({ chart: ctx.conditionalChart ?? chart, source, chartPath }),
    bga: ctx.hasBGA
      ? playBGARemoteBytes({
          chart,
          source,
          chartPath,
          timeline: practiceBGATimeline(ctx),
          poorFallbackKey: ctx.poorBGAFallbackKey,
          bmsonBGACues: ctx.options.nonstop?.bmsonBGA,
          videoFiles: collectPlayVideoFiles(chart, ctx.options.nonstop?.stages),
        })
      : 0,
  };
}

/**
 * Decodes every BMP resource referenced by the chart's BGA timelines into a Pixi `Texture`, keyed by the same string
 * the timeline cues reference. Loads run with bounded parallelism so a long preamble doesn't gate the playfield
 * without fanning browser decoders out without limit.
 */
export async function prepareBGA(ctx: PlayMediaContext, onProgress?: (fraction: number) => void): Promise<void> {
  const chartEntry = ctx.chart;
  const source = ctx.source;
  ctx.bgaMissing = false;
  if (!chartEntry || !source || !ctx.hasBGA) {
    return;
  }
  // Use the control-flow-resolved chart so #IF-gated BMP / bga header declarations match the chosen #RANDOM branch.
  const chart = ctx.resolvedChart ?? chartEntry.chart;
  // Loaded as the beatoraja prep loads them (`chart/play-bga.ts`): base + POOR textures keep their blacks, the layer
  // track's are keyed out for BMS, videos keep independent plane playheads, and `#BGAxx` aliases share source views.
  await loadPlayBGA({
    chart,
    keyBoundBGACues: keyBoundBGAToLoad(ctx),
    bmsonBGACues: ctx.options.nonstop?.bmsonBGA,
    videoFiles: collectPlayVideoFiles(chart, ctx.options.nonstop?.stages),
    source,
    chartPath: chartEntry.chartPath,
    timeline: practiceBGATimeline(ctx),
    poorFallbackKey: ctx.poorBGAFallbackKey,
    into: {
      textures: ctx.bgaTextures,
      layerTextures: ctx.bgaLayerTextures,
      videos: ctx.bgaVideos,
      subRegionOrigins: ctx.bgaSubRegionOrigins,
    },
    transcode: {
      maxLongEdgePx: ctx.options.bgaTranscodeMaxLongEdgePx,
      useWebCodecs: ctx.options.bgaTranscodeUseWebCodecs,
      ...(ctx.options.bgaTranscodeQuality !== undefined ? { quality: ctx.options.bgaTranscodeQuality } : {}),
    },
    tempo: ctx.playbackTempo,
    isCancelled: () => ctx.disposed,
    onProgress,
  });
  if (ctx.disposed) return;
  // Every file the chart names is missing (a Bemuse server's song whose package holds no BGA and serves no video): the
  // monitor shows SOUND ONLY rather than a black square.
  ctx.bgaMissing = !hasLoadedBGA(ctx);
  ctx.bgaOverflow = resolvePlayBGAOverflow({
    chart,
    chartPath: chartEntry.chartPath,
    files: source.files,
    // KaleidBeat judges by the images of the chart's `#BMPxx`, which its own video is not.
    textures: [
      ...[...ctx.bgaTextures].filter(([key]) => ctx.bgaVideos.get(key)?.file === undefined).map(([, image]) => image),
      ...ctx.bgaLayerTextures.values(),
    ],
  });
  // An LRX chart that moves, crops or chains its BGA, or uses layer 203 / 204, is drawn as plugout draws it.
  const program =
    ctx.timingResolver !== undefined ? resolveLRXBGAProgram(chart, ctx.timingResolver.beatToSeconds) : undefined;
  if (program !== undefined) {
    ctx.lrxBGA?.dispose();
    ctx.lrxBGA = new LRXBGACompositor(
      program,
      { textures: ctx.bgaTextures, layerTextures: ctx.bgaLayerTextures, videos: ctx.bgaVideos },
      {
        seconds: () => ctx.engineFrame?.currentSeconds ?? 0,
        showsPoor: () => ctx.lastPoorAt > 0 && ctx.playClock() - ctx.lastPoorAt < LRX_POOR_SECONDS * 1000,
      },
    );
  }
  // Eager-upload every freshly loaded BGA texture (and any sub-region aliases registered above) so the first BGA
  // cue mid-chart doesn't stall on its own first sample. Mirrors the skin path in `prepare()`. This is fire-and-
  // forget from the prepareBGA callsite — `bgaReadyPromise` already gates chart start, and adding the upload to
  // its tail just lengthens that promise by the upload work, which is what we want.
  await ctx.preparePixiUpload(ctx.bgaTextures.values());
  if (ctx.disposed) return;
  await ctx.preparePixiUpload(ctx.bgaLayerTextures.values());
}

export function disposeGameplayAudioGraphAfterDelay(
  graph: {
    session: WebAudioSession | undefined;
    nonstopMixer?: NonstopStageMixer | undefined;
    bus: AudioBusHandle | undefined;
    context: AudioContext | undefined;
  },
  delayMs: number,
): void {
  const cleanup = (): void => {
    void graph.session?.dispose();
    graph.nonstopMixer?.dispose();
    closePlayAudioGraph({ audioBus: graph.bus, audioContext: graph.context });
  };
  if (delayMs <= 0) {
    cleanup();
    return;
  }
  window.setTimeout(cleanup, delayMs);
}

/** What {@link disposePlayAudio} tears down: the media state, and what the audio tail is measured against. */
export interface PlayMediaTeardownContext extends PlayMediaContext {
  readonly chartEnded: boolean;
  readonly notes: readonly NoteInPlay[];
  readonly autoSampleTriggers: readonly TimedSampleTrigger[];
  currentSeconds(): number;
}

/**
 * Releases the play's audio graph as the play is disposed (`PlaySession.dispose`); after a natural end with
 * `preserveAudioTail`, the graph is kept until the last samples have rung out.
 */
export function disposePlayAudio(ctx: PlayMediaTeardownContext, options: PlayDisposeOptions): void {
  // WebAudioSession owns the in-flight BufferSource tracking that the bus's connected sources hang off of, so
  // dispose it BEFORE we tear the bus down — that gives the session a chance to call `node.stop()` on every
  // still-playing source so they don't survive into the next chart's bus and bleed audio through. Fire-and-
  // forget the returned promise; the session's dispose path is best-effort.
  const preserveAudioTail = options.preserveAudioTail === true && ctx.chartEnded;
  const audioTailChart = ctx.resolvedChart ?? ctx.chart?.chart;
  const playTempo = ctx.playbackTempo;
  const audioTailCleanupDelayMs =
    preserveAudioTail && audioTailChart !== undefined
      ? chartToElapsedSeconds(
          resolveGameplayAudioTailCleanupDelayMs(
            {
              chart: audioTailChart,
              notes: ctx.notes,
              autoSampleTriggers: ctx.autoSampleTriggers,
              decodedSamples: ctx.decodedSamples,
              bmsonSlicePlayback: ctx.bmsonSlicePlayback,
              ...(ctx.synthesizedSamples !== undefined ? { synthesizedSamples: ctx.synthesizedSamples } : {}),
              midiFiles: ctx.midiFiles,
              ...(ctx.nonstopMixer !== undefined ? { stageMixer: ctx.nonstopMixer } : {}),
              currentSeconds: ctx.currentSeconds(),
            },
            playTempo / samplePlaybackRate(ctx),
          ),
          playTempo,
        )
      : 0;
  const webAudioSession = ctx.webAudioSession;
  ctx.webAudioSession = undefined;
  // A NONSTOP play's background sound runs through its stage gains, so they go with the graph, after the tail.
  const nonstopMixer = ctx.nonstopMixer;
  ctx.nonstopMixer = undefined;
  const playAudio = ctx.playAudio;
  if (playAudio !== undefined) {
    // The audio service closes the graph it opened (its analyser included), the session's sources first.
    ctx.playAudio = undefined;
    ctx.audioAnalyzer = undefined;
    ctx.audioBus = undefined;
    ctx.audioContext = undefined;
    playAudio.close({
      delayMs: preserveAudioTail ? audioTailCleanupDelayMs : 0,
      beforeClose: async () => {
        await webAudioSession?.dispose();
        nonstopMixer?.dispose();
      },
    });
    return;
  }
  // Tear down the bus before closing the AudioContext so its `disconnect()` calls don't race with context shutdown.
  // The bus doesn't own the AudioContext itself; closing that is the next step.
  ctx.audioAnalyzer?.dispose();
  ctx.audioAnalyzer = undefined;
  const audioBus = ctx.audioBus;
  ctx.audioBus = undefined;
  const audioContext = ctx.audioContext;
  ctx.audioContext = undefined;
  disposeGameplayAudioGraphAfterDelay(
    {
      session: webAudioSession,
      nonstopMixer,
      bus: audioBus,
      context: audioContext,
    },
    preserveAudioTail ? audioTailCleanupDelayMs : 0,
  );
}

/** Stops the BGA videos and lets go of them as the play is disposed. */
export function disposeBGAVideos(ctx: {
  readonly bgaVideos: Map<string, PlayBGAVideo>;
  bgaActiveVideos: Record<string, { key: string; cueSeconds: number } | undefined>;
}): void {
  // Pause every BGA video BEFORE we touch textures. The Pixi `VideoSource` wrapping each video registers a
  // `requestVideoFrameCallback` that re-uploads frames into the GL texture as they decode — leaving those callbacks
  // in flight while we destroy the textures throws inside the GL texture system. Pausing also revokes the Blob URL so
  // the underlying buffer can be released.
  for (const handle of new Set(ctx.bgaVideos.values())) releaseVideo(handle);
  ctx.bgaVideos.clear();
  ctx.bgaActiveVideos = {};
}

/**
 * The guide sounds decoded through the audio service: the ones the sound set has and that decode. None without a
 * service or without sounds.
 */
export async function decodeGuideSounds(
  audio: Pick<AudioService, 'decodeSound'> | undefined,
  sounds: PlaySessionOptions['guideSounds'],
): Promise<Map<GuideSound, AudioBuffer>> {
  const decoded = new Map<GuideSound, AudioBuffer>();
  if (audio === undefined || sounds === undefined) return decoded;
  await Promise.all(
    (Object.entries(sounds) as [GuideSound, SystemSound | undefined][]).map(async ([name, sound]) => {
      if (sound === undefined) return;
      const buffer = await audio.decodeSound(sound).catch(() => undefined);
      if (buffer !== undefined) decoded.set(name, buffer);
    }),
  );
  return decoded;
}
