/**
 * The loudness analysis mix: a chart's AUTO play rendered offline through the play's own audio path, so what is measured
 * is what the play sounds before its normalization gain and the player's master volume.
 *
 * {@link planLoudnessMix} picks the sounds an AUTO play queues — the chart's sample triggers (BGM and every playable
 * lane's keysound, invisible notes left out, nothing past an LR2 tempo reversal) and its `#xxx97` / `#xxx98` volume
 * changes — and when each falls on the output clock at the play's tempo. {@link renderLoudnessMix} then plays them
 * through a `WebAudioSession` on an audio bus built as the play's was (compressor mode, stages and parameters, bus
 * volumes) in an `OfflineAudioContext`: the routing, `#WAVCMD` / `#EXWAV` gains, monophonic retriggers, bmson slices
 * and LRX voices are the play's own code. A long mix renders in segments side by side, each joining the mix as a play
 * that seeks there does, after a short pre-roll that lets the compressors settle.
 *
 * The mix is rendered at unity master gain, before `#VOLWAV` (and the Bemuse ReplayGain folded into it). That stage
 * comes after every compressor and only scales the signal, so its loudness and true peak are the measurement's moved
 * by its dB (`offsetLoudnessMeasurement`): a measurement stays valid whatever `#VOLWAV` the chart plays at.
 */
import {
  firesBeforeTempoReversal,
  isInvisibleNoteChannel,
  resolveBmsWAVResources,
  usesMonophonicWAVPlayback,
  type ResolvedChart,
} from '@be-music/chart-model';
import { normalizeObjectKey, resolveBMSBase, type BeMusicEvent, type BeMusicJSON } from '@be-music/chart-source';
import {
  buildAudioBus,
  type AudioBusChannel,
  type AudioBusHandle,
  type CompressorEngine,
  type CompressorMode,
  type CompressorParams,
  type CompressorStages,
  type TunableCompressor,
} from './audio-bus.ts';
import { runBrowserTask } from '../compute/index.ts';
import {
  finishLoudnessMeter,
  loudnessSubBlockFrames,
  meterLoudnessPart,
  type LoudnessMeterInput,
  type LoudnessMeterPart,
} from './loudness-meter.ts';
import {
  LOUDNESS_ANALYSIS_CHANNELS,
  LOUDNESS_DEFAULT_ANALYSIS_SAMPLE_RATE,
  LOUDNESS_MAX_ANALYSIS_PCM_BYTES,
  LOUDNESS_MIN_ANALYSIS_SECONDS,
  type LoudnessMeasurement,
} from './loudness.ts';
import {
  clampSampleDuration,
  clampSampleOffset,
  createWebAudioSession,
  decodedSampleKey,
  type WebAudioMIDIFile,
  type WebAudioSessionSlicePlayback,
} from './web-audio-session.ts';

/**
 * Version of the rules the analysis mix is made by: part of what a measurement is cached under. Bump it when what
 * {@link planLoudnessMix} picks or how {@link renderLoudnessMix} sounds it changes.
 */
export const LOUDNESS_MIX_VERSION = 'web-audio-mix-v3';

/** The play's audio bus as the analysis rebuilds it ({@link snapshotAudioBusSettings}). */
export interface LoudnessBusSettings {
  readonly mode: CompressorMode;
  readonly engine: CompressorEngine;
  readonly stages: Readonly<CompressorStages>;
  readonly volumes: Readonly<Record<AudioBusChannel, number>>;
  readonly compressorParams: Readonly<Record<TunableCompressor, Readonly<CompressorParams>>>;
}

const TUNABLE_COMPRESSORS: readonly TunableCompressor[] = ['key', 'bgm', 'master', 'legacy'];

/** What the analysis needs of the play's bus: everything that shapes its mix before the master-gain stage. */
export function snapshotAudioBusSettings(
  bus: Pick<AudioBusHandle, 'getMode' | 'getEngine' | 'getStageEnabled' | 'getBusVolume' | 'getCompressorParams'>,
): LoudnessBusSettings {
  return {
    mode: bus.getMode(),
    engine: bus.getEngine(),
    stages: { key: bus.getStageEnabled('key'), bgm: bus.getStageEnabled('bgm'), master: bus.getStageEnabled('master') },
    volumes: { key: bus.getBusVolume('key'), bgm: bus.getBusVolume('bgm') },
    compressorParams: Object.fromEntries(
      TUNABLE_COMPRESSORS.map((compressor) => [compressor, bus.getCompressorParams(compressor)]),
    ) as Record<TunableCompressor, CompressorParams>,
  };
}

/** What a play's analysis mix is made of. */
export interface LoudnessMixInput {
  /** The control-flow-resolved chart the play sounds. */
  readonly chart: BeMusicJSON;
  /** The chart's resolution, whose triggers and volume changes the AUTO play queues. */
  readonly resolved: Pick<ResolvedChart, 'sampleTriggers' | 'volumeChanges' | 'reversal'>;
  /** The play's decoded (and, for keep pitch, stretched) samples, by `decodedSampleKey`. */
  readonly decodedSamples: ReadonlyMap<string, AudioBuffer>;
  readonly wavCmdVolumeMultipliers: ReadonlyMap<string, number>;
  readonly bmsonSlicePlayback?: ReadonlyMap<BeMusicEvent, WebAudioSessionSlicePlayback>;
  /** The synthesized sounds of a `.bmd` chart's objects (`WebAudioSessionContext.synthesizedSamples`). */
  readonly synthesizedSamples?: ReadonlyMap<BeMusicEvent, AudioBuffer>;
  /** The voice each of those objects plays in (`WebAudioSessionContext.synthesizedVoices`). */
  readonly synthesizedVoices?: ReadonlyMap<BeMusicEvent, string>;
  /** The chart's rendered MIDI files (`WebAudioSessionContext.midiFiles`). */
  readonly midiFiles?: readonly WebAudioMIDIFile[];
  /** Every sample's playback rate (`resolveSamplePlaybackRate`). */
  readonly playbackRate: number;
  /** The play tempo: chart seconds per second of output. */
  readonly tempo: number;
  readonly bus: LoudnessBusSettings;
}

/** One sound of the mix and when it starts, in seconds of output from the chart's start. */
export interface LoudnessMixSound {
  readonly event: BeMusicEvent;
  readonly outputSeconds: number;
  readonly sampleKey?: string;
}

export interface LoudnessMixPlan {
  /** Volume changes and sample triggers in time order (a volume change first at the same time). */
  readonly sounds: readonly LoudnessMixSound[];
  /** When the last sound has rung out, in output seconds: how long the mix renders. */
  readonly endSeconds: number;
  /**
   * The rate the mix renders and is measured at: the one most of its samples decoded at, so none is resampled
   * ({@link LOUDNESS_DEFAULT_ANALYSIS_SAMPLE_RATE} when none decoded).
   */
  readonly sampleRate: number;
  /**
   * Sample keys a sound names with no decoded sample. The mix plays without them, as the play does; the cache key notes
   * each as missing, so the chart measures again once its file decodes.
   */
  readonly missingSampleKeys: readonly string[];
}

/** Picks the sounds of the AUTO play of `input` and when it ends (see the module comment). */
export function planLoudnessMix(input: LoudnessMixInput): LoudnessMixPlan {
  const { chart, resolved } = input;
  const tempo = Number.isFinite(input.tempo) && input.tempo > 0 ? input.tempo : 1;
  const rate = Number.isFinite(input.playbackRate) && input.playbackRate > 0 ? input.playbackRate : 1;
  const wavResources = resolveBmsWAVResources(chart);
  const base = resolveBMSBase(chart);
  const longKeys = chart.sourceFormat === 'bmson';
  const outputAt = (chartSeconds: number): number => Math.max(0, chartSeconds) / tempo;
  const sounds: Array<LoudnessMixSound & { order: number }> = [];
  for (const change of resolved.volumeChanges) {
    if (!firesBeforeTempoReversal(resolved.reversal, change.seconds, change.event.channel)) continue;
    sounds.push({ event: change.event, outputSeconds: outputAt(change.seconds), order: 0 });
  }
  const missing = new Set<string>();
  const buffers = new Set<AudioBuffer>();
  let endSeconds = 0;
  for (const trigger of resolved.sampleTriggers) {
    if (isInvisibleNoteChannel(trigger.channel)) continue;
    if (!firesBeforeTempoReversal(resolved.reversal, trigger.seconds, trigger.channel)) continue;
    const sampleKey = normalizeObjectKey(trigger.event.value, base, longKeys);
    const path = wavResources[sampleKey];
    if (typeof path !== 'string') continue;
    const outputSeconds = outputAt(trigger.seconds);
    sounds.push({ event: trigger.event, outputSeconds, sampleKey, order: 1 });
    const buffer =
      input.synthesizedSamples?.get(trigger.event) ??
      input.decodedSamples.get(decodedSampleKey(path, sampleKey)) ??
      input.decodedSamples.get(decodedSampleKey(path));
    if (buffer === undefined) {
      missing.add(sampleKey);
      continue;
    }
    buffers.add(buffer);
    const slice = input.bmsonSlicePlayback?.get(trigger.event);
    const offset = clampSampleOffset(slice?.offsetSeconds, buffer.duration);
    const duration = clampSampleDuration(slice?.durationSeconds, buffer.duration, offset);
    const sampleSeconds =
      duration !== undefined
        ? Math.min(duration + (slice?.releaseSeconds ?? 0), buffer.duration - offset)
        : Math.max(0, buffer.duration - offset);
    const voiceRate = slice?.rate !== undefined && slice.rate > 0 ? slice.rate : 1;
    endSeconds = Math.max(endSeconds, outputSeconds + sampleSeconds / (rate * voiceRate));
  }
  for (const { event, seconds, buffer } of input.midiFiles ?? []) {
    const outputSeconds = outputAt(seconds);
    sounds.push({ event, outputSeconds, sampleKey: event.value, order: 1 });
    buffers.add(buffer);
    endSeconds = Math.max(endSeconds, outputSeconds + buffer.duration / rate);
  }
  sounds.sort((left, right) => left.outputSeconds - right.outputSeconds || left.order - right.order);
  return {
    sounds: sounds.map(({ order: _order, ...sound }) => sound),
    endSeconds,
    sampleRate: mostCommonSampleRate(buffers),
    missingSampleKeys: [...missing].sort(),
  };
}

/** The rate most of `buffers` have, the higher on a tie; {@link LOUDNESS_DEFAULT_ANALYSIS_SAMPLE_RATE} without one. */
function mostCommonSampleRate(buffers: ReadonlySet<Pick<AudioBuffer, 'sampleRate'>>): number {
  const counts = new Map<number, number>();
  for (const { sampleRate } of buffers) {
    if (Number.isFinite(sampleRate) && sampleRate > 0) counts.set(sampleRate, (counts.get(sampleRate) ?? 0) + 1);
  }
  let best = LOUDNESS_DEFAULT_ANALYSIS_SAMPLE_RATE;
  let bestCount = 0;
  for (const [rate, count] of counts) {
    if (count > bestCount || (count === bestCount && rate > best)) {
      best = rate;
      bestCount = count;
    }
  }
  return best;
}

/** The frames a plan renders, or why it cannot be measured. */
export function resolveLoudnessMixFrames(plan: Pick<LoudnessMixPlan, 'endSeconds' | 'sampleRate'>): number {
  const frames = Math.ceil(plan.endSeconds * plan.sampleRate);
  if (!Number.isSafeInteger(frames) || frames < Math.round(LOUDNESS_MIN_ANALYSIS_SECONDS * plan.sampleRate)) {
    throw new Error('Invalid or too short analysis duration');
  }
  if (frames * LOUDNESS_ANALYSIS_CHANNELS * 4 > LOUDNESS_MAX_ANALYSIS_PCM_BYTES) {
    throw new Error('Analysis mix is over the memory budget');
  }
  return frames;
}

/**
 * How far ahead of the render the mix's sounds are queued, and how often the render stops to queue more. A sound queued
 * long before it plays costs the render on every quantum until then, so queueing the whole chart at once grows with the
 * square of its length; the play's engine also queues only a little ahead.
 */
const RENDER_QUEUE_AHEAD_SECONDS = 2;
const RENDER_QUEUE_INTERVAL_SECONDS = 1;

const round = (value: number): number => Math.round(value * 1e6) / 1e6;

/**
 * Everything of `input` and `plan` that shapes the mix, as one string, for the cache key: the bus settings, the rates,
 * the slots' paths and gains, and each sound with its time, channel, sample and slice. The samples' contents are
 * hashed separately (`loudness-cache.ts`).
 */
export function describeLoudnessMix(input: LoudnessMixInput, plan: LoudnessMixPlan): string {
  const wavResources = resolveBmsWAVResources(input.chart);
  const usedKeys = [
    ...new Set(plan.sounds.flatMap((sound) => (sound.sampleKey === undefined ? [] : [sound.sampleKey]))),
  ].sort();
  return JSON.stringify({
    format: input.chart.sourceFormat,
    playbackRate: round(input.playbackRate),
    tempo: round(input.tempo),
    bus: input.bus,
    slots: usedKeys.map((key) => [
      key,
      wavResources[key],
      input.wavCmdVolumeMultipliers.get(key) ?? 1,
      usesMonophonicWAVPlayback(input.chart, key),
    ]),
    sounds: plan.sounds.map((sound) => {
      const slice = input.bmsonSlicePlayback?.get(sound.event);
      return [round(sound.outputSeconds), sound.event.channel, sound.event.value, slice ?? null];
    }),
  });
}

/**
 * The render splits a long mix into segments that render side by side, each in its own `OfflineAudioContext` (a
 * browser renders each on a thread of its own). A segment starts its render this long before the part of the mix it
 * keeps, so the bus's compressors have heard what came before when that part begins.
 */
const RENDER_SEGMENT_PREROLL_SECONDS = 2;
/** Shortest part of the mix a segment keeps: a shorter mix renders in fewer segments, down to one. */
const RENDER_SEGMENT_MIN_SECONDS = 20;
/** Most segments one mix renders in at once. */
const RENDER_SEGMENT_MAX_COUNT = 4;
/** Web Audio renders in quanta of this many frames. */
const RENDER_QUANTUM_FRAMES = 128;
/** Segments join on a frame that starts both a render quantum and a 100 ms block of the meter. */
function segmentAlignFrames(sampleRate: number): number {
  const gcd = (left: number, right: number): number => (right === 0 ? left : gcd(right, left % right));
  const subBlock = loudnessSubBlockFrames(sampleRate);
  return (RENDER_QUANTUM_FRAMES * subBlock) / gcd(RENDER_QUANTUM_FRAMES, subBlock);
}

/** One segment of the render: it renders frames `[renderFrom, keepTo)` of the mix and keeps `[keepFrom, keepTo)`. */
export interface LoudnessRenderSegment {
  readonly renderFrom: number;
  readonly keepFrom: number;
  readonly keepTo: number;
}

/** How many segments a render may run at once on this device: one core is left to the page. */
export function resolveLoudnessRenderConcurrency(hardwareConcurrency: number | undefined): number {
  const cores = hardwareConcurrency !== undefined && Number.isFinite(hardwareConcurrency) ? hardwareConcurrency : 1;
  return Math.max(1, Math.min(RENDER_SEGMENT_MAX_COUNT, Math.floor(cores) - 1));
}

/**
 * Splits a mix of `frames` into at most `concurrency` segments that each keep {@link RENDER_SEGMENT_MIN_SECONDS} or
 * more, on frames that start a render quantum and a 100 ms block of the meter, each rendering
 * {@link RENDER_SEGMENT_PREROLL_SECONDS} before what it keeps.
 */
export function planLoudnessRenderSegments(
  frames: number,
  concurrency: number,
  sampleRate: number,
): LoudnessRenderSegment[] {
  const minFrames = RENDER_SEGMENT_MIN_SECONDS * sampleRate;
  const align = segmentAlignFrames(sampleRate);
  const count = Math.max(1, Math.min(Math.floor(concurrency), Math.floor(frames / minFrames)));
  const preroll = RENDER_SEGMENT_PREROLL_SECONDS * sampleRate;
  const boundary = (index: number): number =>
    index === count ? frames : Math.floor((frames * index) / count / align) * align;
  return Array.from({ length: count }, (_, index) => {
    const keepFrom = boundary(index);
    return { renderFrom: Math.max(0, keepFrom - preroll), keepFrom, keepTo: boundary(index + 1) };
  });
}

/** Options of {@link renderLoudnessMix}. */
export interface RenderLoudnessMixOptions {
  /** How many segments may render at once; `resolveLoudnessRenderConcurrency` of the device's cores by default. */
  readonly concurrency?: number;
  /** Reports how much of the work is done, 0 to 1, as the segments render (and are measured); never goes back. */
  readonly onProgress?: (fraction: number) => void;
}

/** The share of a segment's work that its render is; measuring it is the rest. */
const RENDER_PROGRESS_SHARE = 0.9;

/** Follows the segments' work. */
export interface LoudnessRenderProgress {
  /** Segment `index` has rendered `frames` of its frames. */
  rendered(index: number, frames: number): void;
  /** Segment `index` is measured (or, when nothing measures it, has rendered whole). */
  finished(index: number): void;
}

/**
 * Turns the segments' progress into the whole job's fraction for `onProgress`: each segment counts by its frames, its
 * render as {@link RENDER_PROGRESS_SHARE} of it when `measured`, all of it otherwise. Reports only when the fraction
 * grows.
 */
export function trackLoudnessRenderProgress(
  segments: readonly LoudnessRenderSegment[],
  measured: boolean,
  onProgress: ((fraction: number) => void) | undefined,
): LoudnessRenderProgress {
  const sizes = segments.map((segment) => segment.keepTo - segment.renderFrom);
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const done = new Float64Array(segments.length);
  const renderShare = measured ? RENDER_PROGRESS_SHARE : 1;
  let reported = 0;
  const report = (): void => {
    if (onProgress === undefined || total <= 0) return;
    const fraction = Math.min(1, done.reduce((sum, value) => sum + value, 0) / total);
    if (fraction <= reported) return;
    reported = fraction;
    onProgress(fraction);
  };
  return {
    rendered(index, frames) {
      const size = sizes[index];
      if (size === undefined) return;
      done[index] = Math.max(done[index]!, renderShare * Math.min(size, Math.max(0, frames)));
      report();
    },
    finished(index) {
      const size = sizes[index];
      if (size === undefined) return;
      done[index] = size;
      report();
    },
  };
}

/** The rendered mix: stereo at the plan's rate, one array per channel. */
export interface RenderedLoudnessMix {
  readonly numberOfChannels: number;
  readonly sampleRate: number;
  readonly length: number;
  getChannelData(channel: number): Float32Array;
}

/**
 * Renders `plan` as the play would sound it, into stereo PCM at its rate (see the module comment). A long mix renders in
 * segments side by side ({@link planLoudnessRenderSegments}): each starts the sounds still ringing where its render
 * begins partway, as a play that seeks there does, and the parts they keep join into the whole mix. Throws when the
 * mix is too short or over the memory budget ({@link resolveLoudnessMixFrames}), or when rendering fails.
 */
export async function renderLoudnessMix(
  input: LoudnessMixInput,
  plan: LoudnessMixPlan,
  options: RenderLoudnessMixOptions = {},
): Promise<RenderedLoudnessMix> {
  const frames = resolveLoudnessMixFrames(plan);
  const concurrency =
    options.concurrency ?? resolveLoudnessRenderConcurrency(globalThis.navigator?.hardwareConcurrency);
  const segments = planLoudnessRenderSegments(frames, concurrency, plan.sampleRate);
  const progress = trackLoudnessRenderProgress(segments, false, options.onProgress);
  const channels = Array.from({ length: LOUDNESS_ANALYSIS_CHANNELS }, () => new Float32Array(frames));
  await Promise.all(
    segments.map(async (segment, index) => {
      const rendered = await renderLoudnessSegment(input, plan, segment, (done) => progress.rendered(index, done));
      progress.finished(index);
      const skip = segment.keepFrom - segment.renderFrom;
      for (let channel = 0; channel < LOUDNESS_ANALYSIS_CHANNELS; channel += 1) {
        channels[channel]!.set(rendered.getChannelData(channel).subarray(skip), segment.keepFrom);
      }
    }),
  );
  return {
    numberOfChannels: LOUDNESS_ANALYSIS_CHANNELS,
    sampleRate: plan.sampleRate,
    length: frames,
    getChannelData: (channel) => {
      const data = channels[channel];
      if (data === undefined) throw new RangeError(`No channel ${channel}`);
      return data;
    },
  };
}

/**
 * Renders `plan` as {@link renderLoudnessMix} does and measures it (`loudness-meter.ts`): each segment is measured in
 * the shared worker pool as soon as it has rendered, and no whole copy of the mix is kept. Throws as
 * {@link renderLoudnessMix} does, and when the mix is silent.
 */
export async function measureLoudnessMix(
  input: LoudnessMixInput,
  plan: LoudnessMixPlan,
  options: RenderLoudnessMixOptions = {},
): Promise<LoudnessMeasurement> {
  const frames = resolveLoudnessMixFrames(plan);
  const concurrency =
    options.concurrency ?? resolveLoudnessRenderConcurrency(globalThis.navigator?.hardwareConcurrency);
  const segments = planLoudnessRenderSegments(frames, concurrency, plan.sampleRate);
  const progress = trackLoudnessRenderProgress(segments, true, options.onProgress);
  // Each segment is measured in the shared worker pool as soon as it has rendered, beside the ones still rendering.
  const parts = await Promise.all(
    segments.map(async (segment, index) => {
      const rendered = await renderLoudnessSegment(input, plan, segment, (done) => progress.rendered(index, done));
      progress.rendered(index, rendered.length);
      const meter: LoudnessMeterInput = {
        channels: Array.from({ length: rendered.numberOfChannels }, (_, channel) => rendered.getChannelData(channel)),
        sampleRate: rendered.sampleRate,
        measureFrom: segment.keepFrom - segment.renderFrom,
        measureTo: segment.keepTo - segment.renderFrom,
        startFrame: segment.renderFrom,
      };
      const part = await runBrowserTask<LoudnessMeterPart>('loudness-meter', meter, () => meterLoudnessPart(meter));
      progress.finished(index);
      return part;
    }),
  );
  return finishLoudnessMeter(parts);
}

/** Renders frames `[renderFrom, keepTo)` of the mix of `plan`; `onRendered` hears how many it has at each stop. */
async function renderLoudnessSegment(
  input: LoudnessMixInput,
  plan: LoudnessMixPlan,
  segment: LoudnessRenderSegment,
  onRendered: (frames: number) => void,
): Promise<AudioBuffer> {
  const frames = segment.keepTo - segment.renderFrom;
  const context = new OfflineAudioContext(LOUDNESS_ANALYSIS_CHANNELS, frames, plan.sampleRate);
  // Output second `startSeconds` of the mix is this context's time 0.
  const startSeconds = segment.renderFrom / plan.sampleRate;
  // The bus and the session take the context the play's do; offline, they only schedule and connect nodes.
  const audioContext = context as unknown as AudioContext;
  const bus = buildAudioBus(audioContext, input.bus.mode, {
    initialStages: input.bus.stages,
    initialEngine: input.bus.engine,
    initialVolumes: input.bus.volumes,
    initialCompressorParams: input.bus.compressorParams,
    output: context.destination,
  });
  // The play's compressors, so the mix measures as it sounds.
  await bus.ready;
  // Unity master gain: `#VOLWAV` applies to the measurement instead (see the module comment).
  const session = createWebAudioSession({
    audioContext,
    audioBus: bus,
    chart: input.chart,
    decodedSamples: input.decodedSamples,
    wavCmdVolumeMultipliers: input.wavCmdVolumeMultipliers,
    ...(input.bmsonSlicePlayback !== undefined ? { bmsonSlicePlayback: input.bmsonSlicePlayback } : {}),
    ...(input.synthesizedSamples !== undefined ? { synthesizedSamples: input.synthesizedSamples } : {}),
    ...(input.synthesizedVoices !== undefined ? { synthesizedVoices: input.synthesizedVoices } : {}),
    ...(input.midiFiles !== undefined ? { midiFiles: input.midiFiles } : {}),
    playbackRate: input.playbackRate,
    tempo: input.tempo,
    getChartStartContextTime: () => -startSeconds,
    backendLabel: 'loudness-analysis',
  });
  try {
    session.start();
    // In time order, as the engine queues them: a retrigger cuts the voice before it, a volume change applies to the
    // voices from its time on. What sounded before the segment starts partway, as after a seek; the render stops
    // every interval to queue what falls due before it is ahead again.
    let next = 0;
    for (; next < plan.sounds.length && plan.sounds[next]!.outputSeconds < startSeconds; next += 1) {
      const sound = plan.sounds[next]!;
      if (sound.sampleKey === undefined) session.triggerEvent?.(sound.event);
      else session.triggerEventAt?.(sound.event, (startSeconds - sound.outputSeconds) * input.tempo);
    }
    const queueUntil = (seconds: number): void => {
      for (; next < plan.sounds.length && plan.sounds[next]!.outputSeconds < startSeconds + seconds; next += 1) {
        const sound = plan.sounds[next]!;
        session.scheduleEventAt(sound.event, sound.outputSeconds);
      }
    };
    queueUntil(RENDER_QUEUE_AHEAD_SECONDS);
    // A stop must fall inside the render, a quantum from its end at the latest.
    const lastStopSeconds = (frames - RENDER_QUANTUM_FRAMES) / plan.sampleRate;
    const stops: Promise<void>[] = [];
    for (let at = RENDER_QUEUE_INTERVAL_SECONDS; at < lastStopSeconds; at += RENDER_QUEUE_INTERVAL_SECONDS) {
      const stopAt = at;
      stops.push(
        context.suspend(stopAt).then(() => {
          queueUntil(stopAt + RENDER_QUEUE_AHEAD_SECONDS);
          onRendered(Math.round(stopAt * plan.sampleRate));
          return context.resume();
        }),
      );
    }
    // A stop that failed left sounds unqueued: the mix is not the play's, so the render fails.
    const queued = Promise.all(stops);
    queued.catch(() => undefined);
    const rendered = await context.startRendering();
    await queued;
    return rendered;
  } finally {
    void session.dispose();
    void bus.dispose();
  }
}
