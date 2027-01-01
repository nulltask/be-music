// How a chart preview (`chart/preview.ts`) sounds each of the chart's triggers: as the play's audio session
// (`runtime/web-audio-session.ts`) does. The select screen's fallback and the PRACTICE bar auditions share it, so what a
// chart says about a sound (`#WAVCMD`, `#EXWAV`, `#xxx97` / `#xxx98`, a bmson slice, an LRX note's own values) is in both.
import {
  collectBmsWAVPlaybackModifiers,
  collectBmsWAVVolumeMultipliers,
  createSoundVoiceResolver,
  listPlayedVolumeChanges,
  playsAtKeysoundVolume,
  resolveBmsWAVResources,
  type BmsWAVPlaybackModifiers,
  type ResolvedChart,
  type TimedSampleTrigger,
} from '@be-music/chart-model';
import {
  resolveSampleVoiceEnvelope,
  SAMPLE_SLICE_FADE_SECONDS,
  type SampleSliceEnvelope,
} from '@be-music/shared-utils/core';
import { clampSampleDuration } from '../runtime/web-audio-session.ts';

/** What a chart says about its sounds beside when they start. */
export interface PreviewSounds {
  /** The file of each slot (`#WAVxx`, or `#EXWAVxx` in its place). */
  readonly wavResources: Readonly<Record<string, string>>;
  /** The slots played with a pitch, balance or length of their own (`#WAVCMD`, `#EXWAV`): `prepareWAVPlaybackBuffer`. */
  readonly modifiers: ReadonlyMap<string, BmsWAVPlaybackModifiers>;
  /** The files whose own sample rate those need (an `#EXWAV` frequency). */
  readonly nativeRatePaths: ReadonlySet<string>;
  /**
   * The gain a trigger starts at beside the chart's level: its slot's volume (`#WAVCMD`, `#EXWAV`), the BGM or key volume
   * in force at its time (`#xxx97` / `#xxx98`), and an LRX note's own.
   */
  gainOf(trigger: Pick<TimedSampleTrigger, 'seconds' | 'channel' | 'event' | 'sampleKey' | 'sampleGain'>): number;
  /** The voice a trigger plays in, where it cuts the sound before it; `undefined` when it overlaps every other sound. */
  readonly voiceOf: (trigger: Pick<TimedSampleTrigger, 'event' | 'sampleKey'>) => string | undefined;
}

/** Times this close count as the same moment. */
const EPSILON_SECONDS = 1e-6;

/** What `resolved` says about its sounds ({@link PreviewSounds}). */
export function resolvePreviewSounds(
  resolved: Pick<ResolvedChart, 'source' | 'sampleTriggers' | 'timing' | 'volumeChanges' | 'reversal'>,
): PreviewSounds {
  const chart = resolved.source;
  const wavResources = resolveBmsWAVResources(chart);
  const modifiers = collectBmsWAVPlaybackModifiers(chart);
  const slotVolumes = collectBmsWAVVolumeMultipliers(chart);
  const nativeRatePaths = new Set<string>();
  for (const [key, { frequencyHz }] of modifiers) {
    const path = wavResources[key];
    if (frequencyHz !== undefined && path !== undefined) nativeRatePaths.add(path);
  }
  const changes = listPlayedVolumeChanges(resolved);
  const voiceOf = createSoundVoiceResolver(resolved);
  const volumeAt = (bus: 'bgm' | 'play', seconds: number): number => {
    let gain = 1;
    for (const change of changes) {
      if (change.seconds > seconds + EPSILON_SECONDS) break;
      if (change.bus === bus) gain = Math.max(0, Math.min(1, change.gain));
    }
    return gain;
  };
  return {
    wavResources,
    modifiers,
    nativeRatePaths,
    gainOf: (trigger) =>
      (slotVolumes.get(trigger.sampleKey) ?? 1) *
      (changes.length === 0
        ? 1
        : volumeAt(playsAtKeysoundVolume(trigger.channel, trigger.event) ? 'play' : 'bgm', trigger.seconds)) *
      (trigger.sampleGain ?? 1),
    voiceOf: (trigger) => voiceOf(trigger.event, trigger.sampleKey),
  };
}

/** The sound a voice plays. */
export interface PreviewSample {
  readonly buffer: AudioBuffer;
  /**
   * Set when `buffer` runs at the play tempo already, its pitch kept: a stretched sample, or a `.bmd` sound synthesized
   * for that tempo. `sourceSeconds` is the length it has at the chart's own tempo, and `segmentStart` where in that the
   * buffer starts (a part of a long sample).
   */
  readonly atTempo?: { readonly sourceSeconds: number; readonly segmentStart: number };
}

/** How one voice plays its buffer, in the buffer's own seconds. */
export interface PreviewVoice {
  readonly offsetSeconds: number;
  /** How much of the buffer it plays before `envelope.fadeOut`; `undefined` plays to the buffer's end. */
  readonly lengthSeconds?: number;
  readonly envelope: SampleSliceEnvelope;
  readonly playbackRate: number;
}

/**
 * How `trigger` plays `sample` at the play tempo `tempo`, from chart second `fromSeconds` on when it started before it (a
 * window previewed from there); `undefined` when nothing of it is left to hear.
 */
export function resolvePreviewVoice(
  trigger: PreviewVoiceTrigger,
  sample: PreviewSample,
  tempo: number,
  fromSeconds: number = trigger.seconds,
): PreviewVoice | undefined {
  const { atTempo } = sample;
  const sourceSeconds = atTempo?.sourceSeconds ?? sample.buffer.duration;
  const carried = fromSeconds > trigger.seconds;
  const part = carried
    ? resolveChartWindowCarryOver(trigger, sourceSeconds, fromSeconds)
    : { offsetSeconds: Math.max(0, trigger.sampleOffsetSeconds ?? 0), durationSeconds: trigger.sampleDurationSeconds };
  if (part === undefined || !(sourceSeconds > part.offsetSeconds)) return undefined;
  const { offsetSeconds } = part;
  const lengthSeconds = clampSampleDuration(part.durationSeconds, sourceSeconds, offsetSeconds);
  // An attack only applies from the sound's start, as in a play that seeks past it.
  const envelope = resolveSampleVoiceEnvelope(
    offsetSeconds,
    lengthSeconds,
    sourceSeconds,
    SAMPLE_SLICE_FADE_SECONDS,
    carried ? 0 : (trigger.sampleAttackSeconds ?? 0),
    trigger.sampleReleaseSeconds ?? 0,
  );
  // A buffer at the tempo is `tempo` times shorter than its sample; another plays `tempo` times as fast.
  const scale = atTempo === undefined ? 1 : tempo;
  return {
    offsetSeconds: Math.max(0, offsetSeconds - (atTempo?.segmentStart ?? 0)) / scale,
    ...(lengthSeconds !== undefined ? { lengthSeconds: lengthSeconds / scale } : {}),
    envelope: { fadeIn: envelope.fadeIn / scale, fadeOut: envelope.fadeOut / scale },
    playbackRate: (atTempo === undefined ? tempo : 1) * previewVoiceRate(trigger),
  };
}

/** What of a trigger decides which part of its sample plays. */
type PreviewVoiceTrigger = Pick<
  TimedSampleTrigger,
  | 'seconds'
  | 'sampleOffsetSeconds'
  | 'sampleDurationSeconds'
  | 'samplePlaybackRate'
  | 'sampleAttackSeconds'
  | 'sampleReleaseSeconds'
>;

/**
 * Pure helper: how to start `trigger`'s sample partway at `windowStartSeconds`, given the sample's length: the offset into
 * it and, for a slice, how much of the slice is left. `undefined` once it has finished.
 */
export function resolveChartWindowCarryOver(
  trigger: Pick<TimedSampleTrigger, 'seconds' | 'sampleOffsetSeconds' | 'sampleDurationSeconds' | 'samplePlaybackRate'>,
  sampleSeconds: number,
  windowStartSeconds: number,
): { offsetSeconds: number; durationSeconds?: number } | undefined {
  // How much of the sample has played: a chart second of it per chart second, times an LRX note's own rate.
  const elapsed = (windowStartSeconds - trigger.seconds) * previewVoiceRate(trigger);
  if (!(elapsed > 0)) return undefined;
  const sampleOffset = trigger.sampleOffsetSeconds ?? 0;
  const length = Math.min(trigger.sampleDurationSeconds ?? Infinity, sampleSeconds - sampleOffset);
  // Less than a millisecond left is nothing to hear.
  if (!(length - elapsed > 0.001)) return undefined;
  const offsetSeconds = sampleOffset + elapsed;
  return trigger.sampleDurationSeconds !== undefined
    ? { offsetSeconds, durationSeconds: trigger.sampleDurationSeconds - elapsed }
    : { offsetSeconds };
}

/** A trigger's own playback rate (an LRX note's `frq`), 1 for any other. */
export function previewVoiceRate(trigger: Pick<TimedSampleTrigger, 'samplePlaybackRate'>): number {
  return trigger.samplePlaybackRate !== undefined && trigger.samplePlaybackRate > 0 ? trigger.samplePlaybackRate : 1;
}
