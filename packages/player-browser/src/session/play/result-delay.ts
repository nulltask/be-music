import { resolveBmsWAVResources, type TimingResolver, type TimedSampleTrigger } from '@be-music/chart-model';
import { type BeMusicEvent, type BeMusicJSON, normalizeObjectKey, resolveIdBase } from '@be-music/chart-source';
import type { NoteInPlay } from '@be-music/player-engine/display';
import type { WebAudioStageMixer } from '../../runtime/nonstop-audio.ts';
import {
  clampSampleDuration,
  clampSampleOffset,
  decodedSampleKey,
  type WebAudioMIDIFile,
  type WebAudioSessionSlicePlayback,
} from '../../runtime/web-audio-session.ts';

const RESULT_DELAY_BEATS = 8;
const RESULT_DELAY_MIN_MS = 50;
const AUDIO_TAIL_PAD_MS = 500;
const AUDIO_TAIL_MAX_MS = 30_000;

export function resolvePostChartResultDelayMs(
  notes: ReadonlyArray<Pick<NoteInPlay, 'beat' | 'endBeat' | 'seconds' | 'endSeconds' | 'conditionalHidden'>>,
  resolver: Pick<TimingResolver, 'beatToSeconds'> | undefined,
  currentSeconds: number,
): number {
  if (notes.length === 0 || resolver === undefined) return RESULT_DELAY_MIN_MS;

  let lastBeat = 0;
  let lastSeconds = 0;
  for (const note of notes) {
    const noteBeat = finiteOr(note.endBeat, note.beat);
    const noteSeconds = finiteOr(note.endSeconds, note.seconds);
    if (noteSeconds > lastSeconds || (Math.abs(noteSeconds - lastSeconds) < 1e-6 && noteBeat > lastBeat)) {
      lastBeat = noteBeat;
      lastSeconds = noteSeconds;
    }
  }

  const targetSeconds = resolver.beatToSeconds(lastBeat + RESULT_DELAY_BEATS);
  if (!Number.isFinite(targetSeconds)) return RESULT_DELAY_MIN_MS;
  const remainingMs = Math.round((targetSeconds - Math.max(currentSeconds, lastSeconds)) * 1000);
  return Math.max(RESULT_DELAY_MIN_MS, remainingMs);
}

/** The sounds of a play: what triggers them, and the decoded samples behind them. */
export interface PlaySounds {
  chart: BeMusicJSON;
  notes: ReadonlyArray<Pick<NoteInPlay, 'event' | 'seconds' | 'conditionalHidden'>>;
  autoSampleTriggers: ReadonlyArray<Pick<TimedSampleTrigger, 'event' | 'seconds'>>;
  decodedSamples: ReadonlyMap<string, AudioBuffer>;
  bmsonSlicePlayback?: ReadonlyMap<BeMusicEvent, WebAudioSessionSlicePlayback>;
  /** The synthesized sounds of a `.bmd` chart's objects, which come before the slots' decoded samples. */
  synthesizedSamples?: ReadonlyMap<BeMusicEvent, AudioBuffer>;
  /** The chart's rendered MIDI files, which no trigger names. */
  midiFiles?: readonly WebAudioMIDIFile[];
  /** How fast the session plays each stage's samples in a NONSTOP play: FIT slows a stage down or speeds it up. */
  stageMixer?: Pick<WebAudioStageMixer, 'stageOf' | 'rate' | 'sliceRate'>;
}

/**
 * The chart second the last sound of a play has rung out at, each note's sound started on time. `chartSecondsPerSampleSecond`
 * is how far the chart goes while a second of a sample plays: 1 when the samples' rate follows the tempo, the tempo when
 * they were stretched to it.
 */
export function resolveAudioEndSeconds(sounds: PlaySounds, chartSecondsPerSampleSecond = 1): number {
  const wavResources = resolveBmsWAVResources(sounds.chart);
  return Math.max(
    resolveLatestSampleEndSeconds(sounds.notes, sounds, wavResources, chartSecondsPerSampleSecond),
    resolveLatestSampleEndSeconds(sounds.autoSampleTriggers, sounds, wavResources, chartSecondsPerSampleSecond),
    ...(sounds.midiFiles ?? []).map(({ event, seconds, buffer }) => {
      const stage = sounds.stageMixer?.stageOf(event.value);
      const stageRate = stage === undefined ? 1 : sounds.stageMixer!.rate(stage);
      return seconds + (buffer.duration / stageRate) * chartSecondsPerSampleSecond;
    }),
  );
}

/**
 * How long the play's audio graph stays from `currentSeconds` on, in chart time, for its last sound to ring out.
 * `chartSecondsPerSampleSecond` is {@link resolveAudioEndSeconds}'s.
 */
export function resolveGameplayAudioTailCleanupDelayMs(
  options: PlaySounds & { currentSeconds: number },
  chartSecondsPerSampleSecond = 1,
): number {
  const latestEndSeconds = resolveAudioEndSeconds(options, chartSecondsPerSampleSecond);
  if (!Number.isFinite(latestEndSeconds) || latestEndSeconds <= options.currentSeconds) return 0;
  const remainingMs = Math.ceil((latestEndSeconds - options.currentSeconds) * 1000) + AUDIO_TAIL_PAD_MS;
  return Math.max(0, Math.min(AUDIO_TAIL_MAX_MS, remainingMs));
}

function resolveLatestSampleEndSeconds(
  timedEvents: ReadonlyArray<{ event: BeMusicEvent; seconds: number }>,
  context: Omit<PlaySounds, 'notes' | 'autoSampleTriggers'>,
  wavResources: Readonly<Record<string, string>>,
  chartSecondsPerSampleSecond: number,
): number {
  let latest = 0;
  for (const timed of timedEvents) {
    const duration = resolveSamplePlaybackDurationSeconds(timed.event, context, wavResources);
    if (duration === undefined) continue;
    latest = Math.max(latest, timed.seconds + duration * chartSecondsPerSampleSecond);
  }
  return latest;
}

function resolveSamplePlaybackDurationSeconds(
  event: BeMusicEvent,
  context: Omit<PlaySounds, 'notes' | 'autoSampleTriggers'>,
  wavResources: Readonly<Record<string, string>>,
): number | undefined {
  const sampleKey = normalizeObjectKey(
    event.value,
    resolveIdBase(context.chart),
    context.chart.sourceFormat === 'bmson',
  );
  const path = wavResources[sampleKey];
  if (typeof path !== 'string') return undefined;
  const buffer =
    context.synthesizedSamples?.get(event) ??
    context.decodedSamples.get(decodedSampleKey(path, sampleKey)) ??
    context.decodedSamples.get(normalizeSamplePath(path));
  if (buffer === undefined) return undefined;
  const slice = context.bmsonSlicePlayback?.get(event);
  const stage = context.stageMixer?.stageOf(sampleKey);
  const stageRate = stage === undefined ? 1 : context.stageMixer!.rate(stage);
  const sliceRate = stage === undefined ? 1 : (context.stageMixer!.sliceRate?.(stage) ?? 1);
  const offsetSeconds = clampSampleOffset((slice?.offsetSeconds ?? 0) / sliceRate, buffer.duration);
  const durationSeconds = clampSampleDuration(
    slice?.durationSeconds !== undefined ? slice.durationSeconds / sliceRate : undefined,
    buffer.duration,
    offsetSeconds,
  );
  const sampleSeconds =
    durationSeconds !== undefined
      ? Math.min(durationSeconds + (slice?.releaseSeconds ?? 0), buffer.duration - offsetSeconds)
      : Math.max(0, buffer.duration - offsetSeconds);
  // An LRX note's own rate plays its window faster or slower, and so does its stage's.
  return sampleSeconds / (stageRate * (slice?.rate !== undefined && slice.rate > 0 ? slice.rate : 1));
}

function normalizeSamplePath(path: string): string {
  return path.replace(/\\/g, '/').toLowerCase();
}

function finiteOr(primary: number | undefined, fallback: number): number {
  return typeof primary === 'number' && Number.isFinite(primary) ? primary : fallback;
}
