import {
  collectBmsWAVVolumeMultipliers,
  collectBmsWAVPlaybackModifiers,
  collectLNOBJEndEvents,
  createMIDIFileEvent,
  createSoundVoiceResolver,
  isBmsBGMVolumeChangeChannel,
  isBMSDynamicVolumeChangeChannel,
  isBMSKeyVolumeChangeChannel,
  openChartFolder,
  playsAtKeysoundVolume,
  parseBMSDynamicVolumeGain,
  resolveBmsWAVResources,
  resolveChartMIDIFile,
  volWAVToLinearGain,
  type ResolvedChart,
  type SoundVoiceResolver,
  type TimedSampleTrigger,
} from '@be-music/chart-model';
import {
  floatToInt16,
  readSampleFrame,
  resolveSampleVoiceEnvelope,
  resolveStereoBalance,
  sampleSliceEnvelopeGain,
  SAMPLE_SLICE_FADE_SECONDS,
  throwIfAborted,
  type SampleSliceEnvelope,
} from '@be-music/shared-utils/core';
import { type BeMusicEvent, normalizeChannel, normalizeObjectKey, resolveIdBase } from '@be-music/chart-source';
import {
  measurePeak,
  renderChartMIDIFile,
  type RenderResult,
  renderSingleSample,
  synthesizeChartBMDSounds,
} from '@be-music/audio-sample';
import { createNodeAudioSink, type AudioSink } from './audio-sink.ts';
import type { AudioSession, CreateAudioSessionContext, PlayerOptions } from '@be-music/player-engine';

const LANDMINE_EXPLOSION_SAMPLE_KEY = '00';
const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const PAUSE_POLL_INTERVAL_MS = 16;
const resolveDefaultBaseDir = (): string => process.cwd();

interface AudioLeadTuning {
  baseLeadMs: number;
  maxLeadMs: number;
  stepUpMs: number;
  stepDownMs: number;
}

interface OutputDynamicsConfig {
  compressorEnabled: boolean;
  compressorThresholdLinear: number;
  compressorInvRatioMinusOne: number;
  compressorAttackCoef: number;
  compressorReleaseCoef: number;
  compressorMakeupGain: number;
  limiterEnabled: boolean;
  limiterCeilingLinear: number;
  limiterReleaseCoef: number;
}

interface PlayableNotePlayback {
  offsetSeconds: number;
  durationSeconds?: number;
  sliceId?: string;
  /** A trigger's own gain, balance, rate and ramps (an LRX note's); see `TimedSampleTrigger`. */
  gain?: number;
  pan?: number;
  rate?: number;
  attackSeconds?: number;
  releaseSeconds?: number;
}

const AUTO_AUDIO_CHUNK_FRAMES = 256;

const MANUAL_AUDIO_CHUNK_FRAMES = 256;

const MANUAL_AUDIO_TARGET_LEAD_MS = 10;

const AUTO_AUDIO_TARGET_LEAD_MS = MANUAL_AUDIO_TARGET_LEAD_MS;

const AUDIO_TARGET_LEAD_MAX_MS = 32;

const AUDIO_TARGET_LEAD_STEP_UP_MS = 1.5;

const AUDIO_TARGET_LEAD_STEP_DOWN_MS = 0.5;

const DEBUG_ACTIVE_AUDIO_FALLBACK_SECONDS = 0.18;

const DEBUG_ACTIVE_AUDIO_SAMPLE_RATE = 44_100;

const RUNTIME_AUDIO_SAMPLE_RATE = 44_100;

const DEFAULT_COMPRESSOR_THRESHOLD_DB = -12;

const DEFAULT_COMPRESSOR_RATIO = 2.5;

const DEFAULT_COMPRESSOR_ATTACK_MS = 8;

const DEFAULT_COMPRESSOR_RELEASE_MS = 120;

const DEFAULT_COMPRESSOR_MAKEUP_DB = 0;

const DEFAULT_LIMITER_CEILING_DB = -0.3;

const DEFAULT_LIMITER_RELEASE_MS = 80;

/** Load the resolved chart's samples and open a Node realtime playback session. */
export async function createNodeAudioSession({
  resolvedChart: resolved,
  options,
  mode,
  onLoadProgress,
}: CreateAudioSessionContext): Promise<AudioSession | undefined> {
  const json = resolved.source;
  const wavResources = resolveBmsWAVResources(json);
  throwIfAborted(options.signal);
  const writeOutput =
    options.writeOutput ??
    ((text: string): void => {
      process.stdout.write(text);
    });
  if (options.audio === false) return undefined;
  const headPaddingMs = options.audioHeadPaddingMs ?? 0;
  const masterVolume = normalizeMasterVolume(options.volume);
  const bgmVolume = normalizeBGMVolume(options.bgmVolume, masterVolume);
  const playVolume = normalizePlayVolume(options.playVolume, masterVolume);
  const chartWAVGain = volWAVToLinearGain(json.bms.volWAV);
  const lnobjEndEvents = collectLNOBJEndEvents(json);
  const runtimeSampleRate = RUNTIME_AUDIO_SAMPLE_RATE;

  onLoadProgress?.({
    ratio: 0.05,
    message: 'Preparing real-time key sounds...',
  });
  throwIfAborted(options.signal);
  const samplesByKey = await buildRuntimeSampleMap(
    resolved,
    options,
    runtimeSampleRate,
    (progress) => {
      const ratio = progress.total <= 0 ? 1 : progress.loaded / progress.total;
      onLoadProgress?.({
        ratio: 0.08 + Math.max(0, Math.min(1, ratio)) * 0.72,
        message: `Loading key sounds... (${progress.loaded}/${progress.total})`,
        detail: progress.samplePath ?? progress.sampleKey,
      });
    },
    chartWAVGain,
    options.signal,
  );
  const synthesizedByEvent = await synthesizeEventSamples(
    resolved,
    options,
    runtimeSampleRate,
    chartWAVGain,
    writeOutput,
  );
  const midiFile = await renderMIDIFileSample(json, options, runtimeSampleRate, chartWAVGain, writeOutput);
  // Cache the chart's object-ID radix so the per-event runtime lookup below uses the same case-sensitivity as the keys
  // in `samplesByKey` (which were extracted from `json.resources.wav` and therefore mirror the chart's authored case).
  const runtimeSampleIdBase = resolveIdBase(json);
  throwIfAborted(options.signal);
  onLoadProgress?.({
    ratio: 0.82,
    message: 'Initializing audio backend...',
  });
  const background = createSilentRenderResult(runtimeSampleRate);

  const sampleRate = toPlaybackSampleRate(background.sampleRate, options.speed ?? 1);
  const samplesPerFrame = mode === 'manual' ? MANUAL_AUDIO_CHUNK_FRAMES : AUTO_AUDIO_CHUNK_FRAMES;
  const leadTuning = createAudioLeadTuning(options, mode);
  const outputDynamics = createOutputDynamicsConfig(options, sampleRate);
  const output = await createNodeAudioSink({
    sampleRate,
    channels: 2,
    samplesPerFrame,
    mode,
    signal: options.signal,
  });
  throwIfAborted(options.signal);
  if (!output) {
    writeOutput('Audio playback disabled: node-web-audio-api is unavailable.\n');
    onLoadProgress?.({
      ratio: 1,
      message: 'Audio unavailable.',
    });
    return undefined;
  }

  const eventPlaybackMap = buildEventPlaybackMap(resolved);
  onLoadProgress?.({
    ratio: 1,
    message: 'Audio ready.',
  });

  let closed = false;
  let abortRequested = false;
  let draining = false;
  let paused = false;
  let playbackTask: Promise<void> | undefined;
  const activeVoices: ActiveVoice[] = [];
  const voiceContext: NodeAudioVoiceContext = {
    json,
    wavResources,
    lnobjEndEvents,
    runtimeSampleIdBase,
    samplesByKey,
    synthesizedByEvent,
    midiFile,
    eventPlaybackMap,
    voiceOf: createSoundVoiceResolver(resolved),
    activeVoices,
    output,
    playVolume,
    bgmVolume,
    dynamicGains: { bgm: 1, play: 1 },
  };

  output.onError(() => {
    writeOutput(`Audio playback stream error (${output.label}).\n`);
  });

  const finish = async (): Promise<void> => {
    if (closed) {
      return;
    }
    draining = true;
    if (!playbackTask) {
      return;
    }
    await playbackTask.catch(() => undefined);
  };

  const dispose = async (): Promise<void> => {
    if (closed) {
      return;
    }
    closed = true;
    abortRequested = true;
    draining = true;

    output.destroy();

    if (playbackTask) {
      await Promise.race([playbackTask.catch(() => undefined), delay(300)]);
    }
  };

  return {
    backendLabel: output.label,
    start: () => {
      if (closed || playbackTask) {
        return;
      }

      playbackTask = playMixedPCMThroughOutput({
        output,
        background,
        activeVoices,
        shouldStop: () => abortRequested,
        isDraining: () => draining,
        isPaused: () => paused,
        mode,
        leadTuning,
        outputDynamics,
        playbackSampleRate: sampleRate,
      }).catch(() => undefined);
    },
    finish,
    dispose,
    chartStartDelayMs: headPaddingMs,
    getClockState: () => output.getClockState(),
    pause: () => {
      if (closed) {
        return;
      }
      paused = true;
      void output.suspend();
    },
    resume: () => {
      if (closed) {
        return;
      }
      paused = false;
      void output.resume();
    },
    getActiveAudioFiles: () => collectActiveAudioFileNames(activeVoices),
    getActiveAudioVoiceCount: () => activeVoices.length,
    ...(midiFile !== undefined
      ? { backgroundSounds: [{ event: midiFile.event, seconds: 0, path: midiFile.path }] }
      : {}),
    triggerEvent: (event: BeMusicEvent) => {
      if (draining || abortRequested || paused) {
        return;
      }
      triggerNodeAudioVoice(voiceContext, event);
    },
    stopChannel:
      mode === 'manual'
        ? (channel: string) => {
            if (paused) {
              return;
            }
            const normalizedChannel = normalizeChannel(channel);
            removeActiveVoicesInPlace(activeVoices, (voice) => voice.channel === normalizedChannel);
          }
        : undefined,
  };
}

/** What a triggered event's voice is resolved from, and the BGM / key volume changes (`97` / `98`) it updates. */
interface NodeAudioVoiceContext {
  readonly json: ResolvedChart['source'];
  readonly wavResources: ReturnType<typeof resolveBmsWAVResources>;
  readonly lnobjEndEvents: ReturnType<typeof collectLNOBJEndEvents>;
  readonly runtimeSampleIdBase: 36 | 62;
  readonly samplesByKey: Map<string, RenderResult>;
  readonly synthesizedByEvent: Map<BeMusicEvent, RenderResult> | undefined;
  readonly midiFile: MIDIFileSample | undefined;
  readonly eventPlaybackMap: Map<BeMusicEvent, PlayableNotePlayback>;
  readonly voiceOf: SoundVoiceResolver;
  readonly activeVoices: ActiveVoice[];
  readonly output: AudioSink;
  readonly playVolume: number;
  readonly bgmVolume: number;
  readonly dynamicGains: { bgm: number; play: number };
}

/** Apply a dynamic volume change, or start the voice an event plays at its volume and balance. */
function triggerNodeAudioVoice(context: NodeAudioVoiceContext, event: BeMusicEvent): void {
  const {
    json,
    wavResources,
    lnobjEndEvents,
    runtimeSampleIdBase,
    samplesByKey,
    synthesizedByEvent,
    midiFile,
    eventPlaybackMap,
    voiceOf,
    activeVoices,
    output,
    playVolume,
    bgmVolume,
    dynamicGains,
  } = context;
  const normalizedChannel = normalizeChannel(event.channel);
  if (isBMSDynamicVolumeChangeChannel(normalizedChannel)) {
    const dynamicGain = parseBMSDynamicVolumeGain(event.value);
    if (dynamicGain === undefined) {
      return;
    }
    if (isBMSKeyVolumeChangeChannel(normalizedChannel)) {
      dynamicGains.play = dynamicGain;
    } else if (isBmsBGMVolumeChangeChannel(normalizedChannel)) {
      dynamicGains.bgm = dynamicGain;
    }
    return;
  }
  if (lnobjEndEvents.has(event)) {
    return;
  }
  // The MIDI file's key is no `#WAVxx` key, so it stays as it is.
  const playsMIDIFile = midiFile !== undefined && event === midiFile.event;
  const normalized = playsMIDIFile
    ? event.value
    : normalizeObjectKey(event.value, runtimeSampleIdBase, json.sourceFormat === 'bmson');
  // An object of a `.bmd` chart that plays a synthesizer definition has a sound of its own: the same slot is a
  // different sound at each BPM it is played at.
  const sample = playsMIDIFile ? midiFile.sample : (synthesizedByEvent?.get(event) ?? samplesByKey.get(normalized));
  if (!sample) {
    return;
  }
  const playback = eventPlaybackMap.get(event);
  const window = resolveVoiceFrameWindow(sample.left.length, sample.sampleRate, playback);
  if (!window) {
    return;
  }
  const voiceKey = voiceOf(event, normalized);
  if (voiceKey !== undefined) {
    removeActiveVoicesInPlace(activeVoices, (voice) => voice.voiceKey === voiceKey);
  }
  const startSeconds = output.getClockState().outputSeconds;
  if (playback?.sliceId) {
    if (activeVoices.some((voice) => voice.sliceId === playback.sliceId && voice.startSeconds === startSeconds)) {
      return;
    }
    removeActiveVoicesInPlace(activeVoices, (voice) => voice.sliceId === playback.sliceId);
  }
  const isPlayLaneSound = playsAtKeysoundVolume(normalizedChannel, event);
  const voiceGain =
    (isPlayLaneSound ? playVolume : bgmVolume) *
    (isPlayLaneSound ? dynamicGains.play : dynamicGains.bgm) *
    (playback?.gain ?? 1);
  if (voiceGain <= 0) {
    return;
  }
  const balance = resolveStereoBalance(playback?.pan ?? 0);
  activeVoices.push({
    sample,
    ...window,
    channel: normalizeChannel(event.channel),
    sampleKey: normalized,
    voiceKey,
    samplePath: playsMIDIFile ? midiFile.path : wavResources[normalized],
    sliceId: playback?.sliceId,
    startSeconds,
    gain: voiceGain,
    ...(playback?.rate !== undefined && playback.rate > 0 && playback.rate !== 1 ? { rate: playback.rate } : {}),
    ...(balance.left !== 1 || balance.right !== 1 ? { leftGain: balance.left, rightGain: balance.right } : {}),
  });
}

export interface ActiveVoice {
  sample: RenderResult;
  /** Source frame the voice started at, which a slice envelope is measured from. */
  startPosition: number;
  position: number;
  endPosition: number;
  slice?: VoiceSlice;
  channel?: string;
  sampleKey?: string;
  /** The voice it plays in, where the next sound of the voice cuts it; absent when it overlaps every other sound. */
  voiceKey?: string | undefined;
  samplePath?: string;
  sliceId?: string;
  startSeconds?: number;
  gain: number;
  /** Source frames the voice moves on per output frame (an LRX note's `frq`); 1 when absent. */
  rate?: number;
  /** Per-channel gains of the voice's stereo balance (an LRX note's `pan`); 1 when absent. */
  leftGain?: number;
  rightGain?: number;
}

/** A slice window that cuts its source file, with the ramps that keep the cut from clicking. */
interface VoiceSlice {
  lengthFrames: number;
  envelope: SampleSliceEnvelope;
}

/**
 * The source frames a triggered sample plays. A bmson slice that cuts its file fades in where it starts inside the
 * file and rings on past its end while it fades out, so the window grows by the fade-out.
 */
export function resolveVoiceFrameWindow(
  sampleLength: number,
  sampleRate: number,
  playback: PlayableNotePlayback | undefined,
): Pick<ActiveVoice, 'startPosition' | 'position' | 'endPosition' | 'slice'> | undefined {
  const offsetFrames = Math.max(0, Math.round((playback?.offsetSeconds ?? 0) * sampleRate));
  const requestedFrames =
    typeof playback?.durationSeconds === 'number' && Number.isFinite(playback.durationSeconds)
      ? Math.max(1, Math.round(playback.durationSeconds * sampleRate))
      : undefined;
  const lengthFrames = Math.min(sampleLength - offsetFrames, requestedFrames ?? sampleLength);
  if (lengthFrames <= 0) {
    return undefined;
  }
  const window = { startPosition: offsetFrames, position: offsetFrames, endPosition: offsetFrames + lengthFrames };
  const envelope = resolveSampleVoiceEnvelope(
    offsetFrames,
    requestedFrames,
    sampleLength,
    Math.round(SAMPLE_SLICE_FADE_SECONDS * sampleRate),
    Math.round((playback?.attackSeconds ?? 0) * sampleRate),
    Math.round((playback?.releaseSeconds ?? 0) * sampleRate),
  );
  if (envelope.fadeIn === 0 && envelope.fadeOut === 0) {
    return window;
  }
  return { ...window, endPosition: window.endPosition + envelope.fadeOut, slice: { lengthFrames, envelope } };
}

/** Adds up to `chunkFrames` of every active voice, from its current position, onto the mix. */
export function mixActiveVoices(
  mixedLeft: Float32Array,
  mixedRight: Float32Array,
  activeVoices: readonly ActiveVoice[],
  chunkFrames: number,
): void {
  // Voice-major accumulation removes a per-sample boundary branch from the hot path.
  for (let voiceIndex = 0; voiceIndex < activeVoices.length; voiceIndex += 1) {
    const voice = activeVoices[voiceIndex]!;
    if (voice.rate !== undefined || voice.leftGain !== undefined) {
      mixShapedVoice(mixedLeft, mixedRight, voice, chunkFrames);
      continue;
    }
    const voiceFrames = Math.min(chunkFrames, voice.endPosition - voice.position);
    if (voiceFrames <= 0) {
      continue;
    }
    const voiceLeft = voice.sample.left;
    const voiceRight = voice.sample.right;
    const voiceGain = voice.gain;
    let sourceFrame = voice.position;
    const slice = voice.slice;
    if (slice) {
      for (let frame = 0; frame < voiceFrames; frame += 1) {
        const frameGain =
          voiceGain * sampleSliceEnvelopeGain(sourceFrame - voice.startPosition, slice.lengthFrames, slice.envelope);
        mixedLeft[frame] += voiceLeft[sourceFrame] * frameGain;
        mixedRight[frame] += voiceRight[sourceFrame] * frameGain;
        sourceFrame += 1;
      }
    } else if (Math.abs(voiceGain - 1) <= 1e-9) {
      for (let frame = 0; frame < voiceFrames; frame += 1) {
        mixedLeft[frame] += voiceLeft[sourceFrame];
        mixedRight[frame] += voiceRight[sourceFrame];
        sourceFrame += 1;
      }
    } else {
      for (let frame = 0; frame < voiceFrames; frame += 1) {
        mixedLeft[frame] += voiceLeft[sourceFrame] * voiceGain;
        mixedRight[frame] += voiceRight[sourceFrame] * voiceGain;
        sourceFrame += 1;
      }
    }
  }
}

/** {@link mixActiveVoices} for a voice with its own rate or balance: it reads its source `rate` frames per output frame. */
function mixShapedVoice(
  mixedLeft: Float32Array,
  mixedRight: Float32Array,
  voice: ActiveVoice,
  chunkFrames: number,
): void {
  const rate = voice.rate ?? 1;
  const leftGain = voice.gain * (voice.leftGain ?? 1);
  const rightGain = voice.gain * (voice.rightGain ?? 1);
  const slice = voice.slice;
  let sourceFrame = voice.position;
  for (let frame = 0; frame < chunkFrames && sourceFrame < voice.endPosition; frame += 1) {
    const envelope = slice
      ? sampleSliceEnvelopeGain(sourceFrame - voice.startPosition, slice.lengthFrames, slice.envelope)
      : 1;
    mixedLeft[frame] += readSampleFrame(voice.sample.left, sourceFrame) * leftGain * envelope;
    mixedRight[frame] += readSampleFrame(voice.sample.right, sourceFrame) * rightGain * envelope;
    sourceFrame += rate;
  }
}

function collectActiveAudioFileNames(activeVoices: ActiveVoice[]): string[] {
  const unique = new Set<string>();
  for (const voice of activeVoices) {
    const label = voice.samplePath ?? voice.sampleKey;
    if (typeof label !== 'string' || label.length === 0) {
      continue;
    }
    unique.add(label);
  }
  return [...unique];
}

/** Decode each referenced sample once to supply lengths for active-audio diagnostics. */
export async function loadNodeAudioSampleDurations(
  resolved: ResolvedChart,
  options: { baseDir?: string; signal?: AbortSignal } = {},
): Promise<Map<string, number>> {
  const { baseDir, signal } = options;
  const triggers = resolved.sampleTriggers;
  const base = resolveIdBase(resolved.source);
  throwIfAborted(signal);
  const uniqueTriggers = new Map<string, TimedSampleTrigger>();
  for (const trigger of triggers) {
    if (!uniqueTriggers.has(trigger.sampleKey)) {
      uniqueTriggers.set(trigger.sampleKey, trigger);
    }
  }

  const durations = new Map<string, number>();
  const playbackModifiers = collectBmsWAVPlaybackModifiers(resolved.source);
  const chartFolder = openChartFolder(baseDir ?? resolveDefaultBaseDir());
  for (const trigger of uniqueTriggers.values()) {
    throwIfAborted(signal);
    const rendered = await renderSingleSample(trigger.sampleKey, trigger.samplePath, {
      chartFolder,
      pathPrefix: resolved.source.bms.pathWAV,
      sampleRate: DEBUG_ACTIVE_AUDIO_SAMPLE_RATE,
      gain: 1,
      fallbackToneSeconds: DEBUG_ACTIVE_AUDIO_FALLBACK_SECONDS,
      signal,
      base,
      playbackModifiers: playbackModifiers.get(trigger.sampleKey),
    });
    durations.set(trigger.sampleKey, rendered.durationSeconds);
  }
  return durations;
}

function removeActiveVoicesInPlace(activeVoices: ActiveVoice[], shouldRemove: (voice: ActiveVoice) => boolean): void {
  let writeIndex = 0;
  for (let readIndex = 0; readIndex < activeVoices.length; readIndex += 1) {
    const voice = activeVoices[readIndex]!;
    if (shouldRemove(voice)) {
      continue;
    }
    if (writeIndex !== readIndex) {
      activeVoices[writeIndex] = voice;
    }
    writeIndex += 1;
  }
  activeVoices.length = writeIndex;
}

function advanceAndPruneActiveVoices(activeVoices: ActiveVoice[], chunkFrames: number): void {
  let writeIndex = 0;
  for (let readIndex = 0; readIndex < activeVoices.length; readIndex += 1) {
    const voice = activeVoices[readIndex]!;
    voice.position += chunkFrames * (voice.rate ?? 1);
    if (voice.position >= voice.endPosition) {
      continue;
    }
    if (writeIndex !== readIndex) {
      activeVoices[writeIndex] = voice;
    }
    writeIndex += 1;
  }
  activeVoices.length = writeIndex;
}

async function playMixedPCMThroughOutput(params: {
  output: AudioSink;
  background: RenderResult;
  activeVoices: ActiveVoice[];
  shouldStop: () => boolean;
  isDraining: () => boolean;
  isPaused: () => boolean;
  mode: 'auto' | 'manual';
  leadTuning: AudioLeadTuning;
  outputDynamics?: OutputDynamicsConfig;
  playbackSampleRate: number;
}): Promise<void> {
  const { output, background, activeVoices, shouldStop, isDraining, isPaused, mode, leadTuning, playbackSampleRate } =
    params;

  const chunkFrames = mode === 'manual' ? MANUAL_AUDIO_CHUNK_FRAMES : AUTO_AUDIO_CHUNK_FRAMES;
  // Keep one reusable PCM buffer and fill through Int16Array to minimize per-sample write overhead.
  const chunkSamples = new Int16Array(chunkFrames * 2);
  const chunk = new Uint8Array(chunkSamples.buffer);
  const mixedLeft = new Float32Array(chunkFrames);
  const mixedRight = new Float32Array(chunkFrames);
  const backgroundLeft = background.left;
  const backgroundRight = background.right;
  const backgroundLength = backgroundLeft.length;
  let playhead = 0;
  const outputStartSeconds = output.getClockState().outputSeconds;
  let adaptiveLeadMs = leadTuning.baseLeadMs;
  const chunkDurationMs = (chunkFrames / playbackSampleRate) * 1000;
  const outputDynamics = params.outputDynamics;
  let compressorGain = 1;
  let limiterGain = 1;

  while (!shouldStop()) {
    if (isPaused()) {
      await delay(PAUSE_POLL_INTERVAL_MS);
      continue;
    }

    const mixStartedAtMs = performance.now();
    await waitForPlaybackRealtime(output, playhead, playbackSampleRate, outputStartSeconds, shouldStop, adaptiveLeadMs);

    const backgroundEnded = playhead >= background.left.length;
    if (isDraining() && backgroundEnded && activeVoices.length === 0) {
      break;
    }

    for (let frame = 0; frame < chunkFrames; frame += 1) {
      const sourceFrame = playhead + frame;
      if (sourceFrame < backgroundLength) {
        mixedLeft[frame] = backgroundLeft[sourceFrame];
        mixedRight[frame] = backgroundRight[sourceFrame];
      } else {
        mixedLeft[frame] = 0;
        mixedRight[frame] = 0;
      }
    }

    mixActiveVoices(mixedLeft, mixedRight, activeVoices, chunkFrames);

    for (let frame = 0; frame < chunkFrames; frame += 1) {
      const sampleOffset = frame * 2;
      let leftSample = mixedLeft[frame];
      let rightSample = mixedRight[frame];

      if (outputDynamics) {
        const level = Math.max(Math.abs(leftSample), Math.abs(rightSample));
        if (outputDynamics.compressorEnabled) {
          const desiredCompressorGain =
            level > outputDynamics.compressorThresholdLinear
              ? Math.pow(level / outputDynamics.compressorThresholdLinear, outputDynamics.compressorInvRatioMinusOne)
              : 1;
          const compressorCoef =
            desiredCompressorGain < compressorGain
              ? outputDynamics.compressorAttackCoef
              : outputDynamics.compressorReleaseCoef;
          compressorGain = desiredCompressorGain + compressorCoef * (compressorGain - desiredCompressorGain);
        } else {
          compressorGain = 1;
        }

        const compressorAppliedGain = compressorGain * outputDynamics.compressorMakeupGain;
        leftSample *= compressorAppliedGain;
        rightSample *= compressorAppliedGain;

        if (outputDynamics.limiterEnabled) {
          const limitedLevel = Math.max(Math.abs(leftSample), Math.abs(rightSample));
          const desiredLimiterGain =
            limitedLevel > outputDynamics.limiterCeilingLinear && limitedLevel > 1e-9
              ? outputDynamics.limiterCeilingLinear / limitedLevel
              : 1;
          if (desiredLimiterGain < limiterGain) {
            // Limiter attack is immediate to avoid transient clipping.
            limiterGain = desiredLimiterGain;
          } else {
            limiterGain = desiredLimiterGain + outputDynamics.limiterReleaseCoef * (limiterGain - desiredLimiterGain);
          }
          leftSample *= limiterGain;
          rightSample *= limiterGain;
        } else {
          limiterGain = 1;
        }
      }

      chunkSamples[sampleOffset] = floatToInt16(leftSample);
      chunkSamples[sampleOffset + 1] = floatToInt16(rightSample);
    }

    advanceAndPruneActiveVoices(activeVoices, chunkFrames);
    playhead += chunkFrames;

    const writable = output.write(chunk);
    if (!writable) {
      await output.waitWritable(shouldStop);
    }

    const mixDurationMs = Math.max(0, performance.now() - mixStartedAtMs);
    adaptiveLeadMs = resolveAdaptiveLeadMs(
      adaptiveLeadMs,
      leadTuning,
      chunkDurationMs,
      mixDurationMs,
      activeVoices.length,
    );
  }

  if (shouldStop()) {
    return;
  }

  await output.end();
}

async function waitForPlaybackRealtime(
  output: AudioSink,
  playheadFrames: number,
  sampleRate: number,
  startOutputSeconds: number,
  shouldStop: () => boolean,
  targetLeadMs: number,
): Promise<void> {
  const safeTargetLeadMs = Number.isFinite(targetLeadMs) ? Math.max(0, targetLeadMs) : MANUAL_AUDIO_TARGET_LEAD_MS;
  const targetLeadFrames = Math.max(0, Math.round((safeTargetLeadMs / 1000) * sampleRate));

  while (!shouldStop()) {
    const outputSeconds = Math.max(0, output.getClockState().outputSeconds - startOutputSeconds);
    const elapsedFrames = Math.floor(outputSeconds * sampleRate);
    const leadFrames = playheadFrames - elapsedFrames;
    if (leadFrames <= targetLeadFrames) {
      return;
    }

    const waitFrames = leadFrames - targetLeadFrames;
    const waitMs = Math.max(1, Math.ceil((waitFrames / sampleRate) * 1000));
    await delay(Math.min(waitMs, 3));
  }
}

function resolveAdaptiveLeadMs(
  currentLeadMs: number,
  tuning: AudioLeadTuning,
  chunkDurationMs: number,
  mixDurationMs: number,
  activeVoiceCount: number,
): number {
  const safeBaseLeadMs = Number.isFinite(tuning.baseLeadMs) ? Math.max(0, tuning.baseLeadMs) : 0;
  const safeMaxLeadMs = Number.isFinite(tuning.maxLeadMs)
    ? Math.max(safeBaseLeadMs, tuning.maxLeadMs)
    : AUDIO_TARGET_LEAD_MAX_MS;
  const safeStepUpMs =
    Number.isFinite(tuning.stepUpMs) && tuning.stepUpMs > 0 ? tuning.stepUpMs : AUDIO_TARGET_LEAD_STEP_UP_MS;
  const safeStepDownMs =
    Number.isFinite(tuning.stepDownMs) && tuning.stepDownMs > 0 ? tuning.stepDownMs : AUDIO_TARGET_LEAD_STEP_DOWN_MS;
  const safeCurrentLeadMs = Number.isFinite(currentLeadMs) ? Math.max(0, currentLeadMs) : safeBaseLeadMs;
  const safeChunkDurationMs = Number.isFinite(chunkDurationMs) ? Math.max(1, chunkDurationMs) : 1;
  const safeMixDurationMs = Number.isFinite(mixDurationMs) ? Math.max(0, mixDurationMs) : 0;

  const loadRatio = safeMixDurationMs / safeChunkDurationMs;
  let nextLeadMs = safeCurrentLeadMs;
  if (loadRatio >= 0.7) {
    nextLeadMs += safeStepUpMs;
  } else if (loadRatio <= 0.45) {
    nextLeadMs -= safeStepDownMs;
  }

  // Keep small baseline latency while granting temporary headroom for dense chord bursts.
  const polyphonyFloorMs = safeBaseLeadMs + Math.max(0, activeVoiceCount - 24) * 0.2;
  const minLeadMs = Math.max(safeBaseLeadMs, Math.min(safeMaxLeadMs, polyphonyFloorMs));
  if (nextLeadMs < minLeadMs) {
    nextLeadMs = minLeadMs;
  }
  return Math.min(safeMaxLeadMs, nextLeadMs);
}

function createAudioLeadTuning(options: PlayerOptions, mode: 'auto' | 'manual'): AudioLeadTuning {
  const defaultBaseLeadMs = mode === 'manual' ? MANUAL_AUDIO_TARGET_LEAD_MS : AUTO_AUDIO_TARGET_LEAD_MS;
  const baseLeadMs = resolvePositiveNumberOption(options.audioLeadMs, defaultBaseLeadMs);
  const maxLeadMs = Math.max(baseLeadMs, resolvePositiveNumberOption(options.audioLeadMaxMs, AUDIO_TARGET_LEAD_MAX_MS));
  const stepUpMs = resolvePositiveNumberOption(options.audioLeadStepUpMs, AUDIO_TARGET_LEAD_STEP_UP_MS);
  const stepDownMs = resolvePositiveNumberOption(options.audioLeadStepDownMs, AUDIO_TARGET_LEAD_STEP_DOWN_MS);
  return {
    baseLeadMs,
    maxLeadMs,
    stepUpMs,
    stepDownMs,
  };
}

function createOutputDynamicsConfig(options: PlayerOptions, sampleRate: number): OutputDynamicsConfig | undefined {
  const limiterEnabled = options.limiter !== false;
  const compressorEnabled = Boolean(options.compressor);
  if (!limiterEnabled && !compressorEnabled) {
    return undefined;
  }

  const compressorThresholdDb = Math.min(
    0,
    resolveFiniteNumberOption(options.compressorThresholdDb, DEFAULT_COMPRESSOR_THRESHOLD_DB),
  );
  const compressorThresholdLinear = Math.max(1e-4, dbToLinear(compressorThresholdDb));
  const compressorRatio = Math.max(
    1.01,
    resolvePositiveNumberOption(options.compressorRatio, DEFAULT_COMPRESSOR_RATIO),
  );
  const compressorInvRatioMinusOne = 1 / compressorRatio - 1;
  const compressorAttackMs = resolvePositiveNumberOption(options.compressorAttackMs, DEFAULT_COMPRESSOR_ATTACK_MS);
  const compressorReleaseMs = resolvePositiveNumberOption(options.compressorReleaseMs, DEFAULT_COMPRESSOR_RELEASE_MS);
  const compressorMakeupDb = resolveFiniteNumberOption(options.compressorMakeupDb, DEFAULT_COMPRESSOR_MAKEUP_DB);
  const compressorMakeupGain = dbToLinear(compressorMakeupDb);

  const limiterCeilingDb = Math.min(0, resolveFiniteNumberOption(options.limiterCeilingDb, DEFAULT_LIMITER_CEILING_DB));
  const limiterCeilingLinear = Math.max(1e-4, dbToLinear(limiterCeilingDb));
  const limiterReleaseMs = resolvePositiveNumberOption(options.limiterReleaseMs, DEFAULT_LIMITER_RELEASE_MS);

  return {
    compressorEnabled,
    compressorThresholdLinear,
    compressorInvRatioMinusOne,
    compressorAttackCoef: resolveTimeSmoothingCoef(compressorAttackMs, sampleRate),
    compressorReleaseCoef: resolveTimeSmoothingCoef(compressorReleaseMs, sampleRate),
    compressorMakeupGain,
    limiterEnabled,
    limiterCeilingLinear,
    limiterReleaseCoef: resolveTimeSmoothingCoef(limiterReleaseMs, sampleRate),
  };
}

function resolveFiniteNumberOption(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return value;
}

function resolveTimeSmoothingCoef(timeMs: number, sampleRate: number): number {
  const safeTimeMs = Number.isFinite(timeMs) ? Math.max(0, timeMs) : 0;
  const safeSampleRate = Number.isFinite(sampleRate) ? Math.max(1, sampleRate) : 1;
  if (safeTimeMs <= 0) {
    return 0;
  }
  return Math.exp(-1 / ((safeTimeMs / 1000) * safeSampleRate));
}

function dbToLinear(db: number): number {
  const safeDb = Number.isFinite(db) ? db : 0;
  return 10 ** (safeDb / 20);
}

function resolvePositiveNumberOption(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return value;
}

async function buildRuntimeSampleMap(
  resolved: ResolvedChart,
  options: PlayerOptions,
  sampleRate: number,
  onProgress?: (progress: { loaded: number; total: number; sampleKey: string; samplePath?: string }) => void,
  chartWAVGain = 1,
  signal?: AbortSignal,
): Promise<Map<string, RenderResult>> {
  throwIfAborted(signal);
  const json = resolved.source;
  const sampleMap = new Map<string, RenderResult>();
  const keys = collectRealtimeAudioSampleKeys(resolved);

  if (keys.length === 0) {
    onProgress?.({
      loaded: 0,
      total: 0,
      sampleKey: '',
      samplePath: undefined,
    });
  }

  const idBase = resolveIdBase(json);
  const wavResources = resolveBmsWAVResources(json);
  const volumeMultipliers = collectBmsWAVVolumeMultipliers(json);
  const playbackModifiers = collectBmsWAVPlaybackModifiers(json);
  const chartFolder = openChartFolder(options.audioBaseDir ?? resolveDefaultBaseDir());
  for (let index = 0; index < keys.length; index += 1) {
    throwIfAborted(signal);
    const key = keys[index];
    const sourcePath = wavResources[key];
    const rendered = await renderSingleSample(key, sourcePath, {
      chartFolder,
      pathPrefix: json.bms.pathWAV,
      sampleRate,
      gain: chartWAVGain * (volumeMultipliers.get(key) ?? 1),
      fallbackToneSeconds:
        typeof options.missingSampleToneSeconds === 'number' &&
        Number.isFinite(options.missingSampleToneSeconds) &&
        options.missingSampleToneSeconds > 0
          ? options.missingSampleToneSeconds
          : 0,
      signal,
      base: idBase,
      playbackModifiers: playbackModifiers.get(key),
    });

    sampleMap.set(key, rendered);
    onProgress?.({
      loaded: index + 1,
      total: keys.length,
      sampleKey: key,
      samplePath: sourcePath,
    });
  }

  return sampleMap;
}

/**
 * The rendered sound of each object of a KaleidBeat `.bmd` chart that plays a synthesizer definition, at the chart's
 * `#VOLWAV` gain; `undefined` for any other chart, and when no SoundFont can be loaded.
 */
async function synthesizeEventSamples(
  resolved: ResolvedChart,
  options: PlayerOptions,
  sampleRate: number,
  gain: number,
  writeOutput: (text: string) => void,
): Promise<Map<BeMusicEvent, RenderResult> | undefined> {
  const sounds = await synthesizeChartBMDSounds(resolved, {
    sampleRate,
    baseDir: options.audioBaseDir ?? resolveDefaultBaseDir(),
    soundFontPath: options.soundFontPath,
    signal: options.signal,
    onWarning: (message) => writeOutput(`${message}\n`),
  });
  if (sounds === undefined) return undefined;
  const results = new Map<object, RenderResult>();
  const byEvent = new Map<BeMusicEvent, RenderResult>();
  for (const [event, sound] of sounds) {
    let result = results.get(sound);
    if (result === undefined) {
      result = toRenderResult(sound, gain);
      results.set(sound, result);
    }
    byEvent.set(event, result);
  }
  return byEvent;
}

/** The chart's rendered `#MIDIFILE`, the event the engine starts it with, and the file's name. */
interface MIDIFileSample {
  readonly event: BeMusicEvent;
  readonly path: string;
  readonly sample: RenderResult;
}

/** Renders the chart's `#MIDIFILE` at the chart's `#VOLWAV` gain; `undefined` when it names none or it cannot play. */
async function renderMIDIFileSample(
  json: ResolvedChart['source'],
  options: PlayerOptions,
  sampleRate: number,
  gain: number,
  writeOutput: (text: string) => void,
): Promise<MIDIFileSample | undefined> {
  const midiFile = resolveChartMIDIFile(json);
  if (midiFile === undefined) return undefined;
  const sound = await renderChartMIDIFile(json, {
    sampleRate,
    baseDir: options.audioBaseDir ?? resolveDefaultBaseDir(),
    soundFontPath: options.soundFontPath,
    signal: options.signal,
    onWarning: (message) => writeOutput(`${message}\n`),
  });
  if (sound === undefined) return undefined;
  return { event: createMIDIFileEvent(), path: midiFile.path, sample: toRenderResult(sound, gain) };
}

/** A synthesized sound at `gain`. */
function toRenderResult(sound: Pick<RenderResult, 'sampleRate' | 'left' | 'right'>, gain: number): RenderResult {
  const left = gain === 1 ? sound.left : sound.left.map((value) => value * gain);
  const right = gain === 1 ? sound.right : sound.right.map((value) => value * gain);
  return {
    sampleRate: sound.sampleRate,
    left,
    right,
    durationSeconds: left.length / sound.sampleRate,
    peak: measurePeak(left, right),
  };
}

function buildEventPlaybackMap(resolved: ResolvedChart): Map<BeMusicEvent, PlayableNotePlayback> {
  const playbackMap = new Map<BeMusicEvent, PlayableNotePlayback>();
  for (const trigger of resolved.sampleTriggers) {
    playbackMap.set(trigger.event, {
      offsetSeconds: trigger.sampleOffsetSeconds,
      durationSeconds: trigger.sampleDurationSeconds,
      sliceId: trigger.sampleSliceId,
      ...(trigger.sampleGain !== undefined ? { gain: trigger.sampleGain } : {}),
      ...(trigger.samplePan !== undefined ? { pan: trigger.samplePan } : {}),
      ...(trigger.samplePlaybackRate !== undefined ? { rate: trigger.samplePlaybackRate } : {}),
      ...(trigger.sampleAttackSeconds !== undefined ? { attackSeconds: trigger.sampleAttackSeconds } : {}),
      ...(trigger.sampleReleaseSeconds !== undefined ? { releaseSeconds: trigger.sampleReleaseSeconds } : {}),
    });
  }
  return playbackMap;
}

function collectRealtimeAudioSampleKeys(resolved: ResolvedChart): string[] {
  const json = resolved.source;
  const wavResources = resolveBmsWAVResources(json);
  const keys = new Set<string>();
  for (const trigger of resolved.sampleTriggers) {
    keys.add(trigger.sampleKey);
  }
  // `#WAV00` sounds when a mine detonates: preload it when the chart has a mine on any lane, the extended 24 / 48 KEY
  // lanes (`DA`–`DO` / `EA`–`EO`) and bmson `mine_channels` included.
  if (
    typeof wavResources[LANDMINE_EXPLOSION_SAMPLE_KEY] === 'string' &&
    wavResources[LANDMINE_EXPLOSION_SAMPLE_KEY].length > 0 &&
    resolved.mines.length > 0
  ) {
    keys.add(LANDMINE_EXPLOSION_SAMPLE_KEY);
  }
  return [...keys];
}

function createSilentRenderResult(sampleRate: number): RenderResult {
  const safeSampleRate = Number.isFinite(sampleRate)
    ? Math.max(8_000, Math.floor(sampleRate))
    : RUNTIME_AUDIO_SAMPLE_RATE;
  const left = new Float32Array(0);
  const right = new Float32Array(0);
  return {
    sampleRate: safeSampleRate,
    left,
    right,
    durationSeconds: 0,
    peak: 0,
  };
}

function normalizeBGMVolume(value: number | undefined, masterVolume = 1): number {
  return normalizeBusVolume(value, masterVolume);
}

function normalizePlayVolume(value: number | undefined, masterVolume = 1): number {
  return normalizeBusVolume(value, masterVolume);
}

function normalizeMasterVolume(value: number | undefined): number {
  return normalizeBusVolume(value, 1);
}

function normalizeBusVolume(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, value) * fallback;
}

function toPlaybackSampleRate(baseSampleRate: number, speed: number): number {
  const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1;
  const scaled = Math.round(baseSampleRate * safeSpeed);
  return Math.max(8_000, Math.min(192_000, scaled));
}
