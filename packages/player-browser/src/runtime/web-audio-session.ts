import {
  isBmsBGMVolumeChangeChannel,
  isBMSKeyVolumeChangeChannel,
  playsAtKeysoundVolume,
  parseBMSDynamicVolumeGain,
  resolveBmsWAVResources,
  collectBmsWAVPlaybackModifiers,
  createSoundVoiceResolver,
  type ResolvedChart,
} from '@be-music/chart-model';
import type { WebAudioStageMixer } from './nonstop-audio.ts';
import { normalizeChannel, normalizeObjectKey, resolveIdBase, type BeMusicEvent } from '@be-music/chart-source';
import type { AudioSession, AudioSessionBackgroundSound, GuideSound } from '@be-music/player-engine';
import {
  normalizePath,
  resolveSampleVoiceEnvelope,
  resolveStereoBalance,
  SAMPLE_SLICE_FADE_SECONDS,
  type SampleSliceEnvelope,
} from '@be-music/shared-utils/core';
import { type AudioBusHandle } from './audio-bus.ts';
import { prepareWAVPlaybackBuffer } from './wav-playback.ts';
import { createDynamicGainSchedule, type DynamicGainSchedule } from './dynamic-gain-schedule.ts';

interface WebAudioSourceHandle {
  node: AudioBufferSourceNode;
  buffer: AudioBuffer;
  gain: GainNode | undefined;
  /**
   * The rate the sample plays at on top of the session's base rate: its NONSTOP stage's rate (1 outside a stage) times
   * its trigger's own (an LRX note's `frq`).
   */
  stageRate: number;
  /** The nodes of a stereo balance (an LRX note's `pan`) between the source and its bus, disconnected with it. */
  balance?: readonly AudioNode[];
  startContextSeconds?: number;
}

/** How long a live tempo change glides the playback rate of the samples already playing, in seconds. */
export const LIVE_TEMPO_RAMP_SECONDS = 0.03;

/**
 * How far ahead of the audio clock the session reports its write head (`AudioSinkClockState.scheduledSeconds`), so the
 * engine queues the chart's background sounds, volume changes and AUTO keysounds that long before they are due, and
 * {@link WebAudioSession.scheduleEventAt} starts each one at its due time with `start(when)`. Without it, a sound
 * starts when the engine's ~60 Hz tick reaches it: up to a tick (and the main thread's timer slip) late, a different
 * amount for each sound. 50 ms covers a tick and a stalled one after it. Nothing a player does waits on it: a press's
 * keysound still starts at once, and judging reads the output clock.
 */
export const WEB_AUDIO_SCHEDULE_AHEAD_SECONDS = 0.05;

/**
 * Per-event playback override produced by the bmson 1.0.0 slicing pipeline. Each entry carries the seek `offset` into
 * the source `sound_channels[]` WAV plus an optional `duration` cap that bounds how long this slice plays before the
 * next note's slice takes over. BMS / json paths leave this map unset and play the whole WAV from `t = 0`.
 */
export interface WebAudioSessionSlicePlayback {
  offsetSeconds: number;
  durationSeconds?: number;
  sliceId?: string;
  /** An LRX note's own gain, on top of the slot's. */
  gain?: number;
  /** An LRX note's stereo balance, −1 (left) to 1 (right). */
  pan?: number;
  /** An LRX note's own playback rate. */
  rate?: number;
  /** An LRX note's fade-in, in seconds of the sample. */
  attackSeconds?: number;
  /** An LRX note's fade-out past the end of `durationSeconds`, in seconds of the sample. */
  releaseSeconds?: number;
}

/** The rendered MIDI file of a chart (`#MIDIFILE`, `chart/midi-file.ts`): a background sound no object stands for. */
export interface WebAudioMIDIFile extends AudioSessionBackgroundSound {
  readonly buffer: AudioBuffer;
}

/**
 * What a prepared chart sounds with: its decoded and rendered sounds, and how each plays. The engine's session, the
 * loudness analysis and the end of a play's sound all take these, so a kind of sound added here reaches each of them.
 */
export interface ChartSounds {
  /** Decoded WAV cache, keyed by lower-cased `normalizePath(resourceWAVPath)`. The session reads from this map but
   *  never mutates it; the host keeps decoding ownership so cross-session caches stay possible. */
  decodedSamples: ReadonlyMap<string, AudioBuffer>;
  /** Per-`#WAVxx` slot gain multiplier produced by `collectBmsWAVCmdVolumeMultipliers` /
   *  `collectBMSExWAVVolumeMultipliers`. Slots without an entry play at unity gain. */
  wavCmdVolumeMultipliers: ReadonlyMap<string, number>;
  /** Optional per-event slice overrides for bmson sound-channel splitting — see
   *  {@link WebAudioSessionSlicePlayback}. */
  bmsonSlicePlayback?: ReadonlyMap<BeMusicEvent, WebAudioSessionSlicePlayback>;
  /**
   * The buffer of each object that plays a synthesizer definition of a KaleidBeat `.bmd` chart
   * (`chart/bmd-synthesis.ts`). It is looked up before the slot's decoded sample: one slot is a different sound at
   * each BPM it is played at, and `#WAVCMD` / `#EXWAV` do not reach it.
   */
  synthesizedSamples?: ReadonlyMap<BeMusicEvent, AudioBuffer>;
  /**
   * The chart's rendered MIDI files. The session hands them to the engine as {@link AudioSession.backgroundSounds} and
   * plays each as a BGM object: on the BGM bus at the `#xxx97` volume of its start, through its NONSTOP stage's fade and
   * rate, and at the session's playback rate.
   */
  midiFiles?: readonly WebAudioMIDIFile[];
  /**
   * A stitched NONSTOP chart's stages (`createNonstopStageMixer`): each sample plays at its stage's rate (FIT changes
   * the pitch), and a stage's background voices go through its fade instead of straight to the BGM bus.
   */
  stageMixer?: WebAudioStageMixer;
}

/**
 * Construction-time inputs for {@link createWebAudioSession}. Decoupled from `BeMusicJSON` resolution so the player's
 * existing prepare path can decode every `#WAVxx` to an `AudioBuffer` once and reuse the same buffer cache across
 * pause / restart / replay cycles without re-decoding.
 */
export interface WebAudioSessionContext extends ChartSounds {
  /** Live `AudioContext` shared with the rest of the player. The session never closes the context — that's the host's
   *  responsibility, since `AudioContext.close()` is irreversible and would brick the select / decide BGM paths. */
  audioContext: AudioContext;
  /** Pre-built audio bus from {@link createAudioBus} — sample sources land at `keyMixer` (player input) or `bgmMixer`
   *  (auto-triggered BGM) per the BMS channel routing rules below. */
  audioBus: AudioBusHandle;
  /**
   * The chart the engine plays, whose events it triggers: its `source` looks up `event.value` → `#WAVxx` slot path, with
   * the `#BASE` radix of `#BASE 62` charts, and it tells which sounds cut each other (`createSoundVoiceResolver`).
   */
  resolvedChart: Pick<ResolvedChart, 'source' | 'sampleTriggers' | 'timing'>;
  /** Native encoded rates for externally decoded/resampled buffers with EXWAV frequency, keyed by decodedSampleKey(path). */
  nativeSampleRates?: ReadonlyMap<string, number>;
  /** Lead-in (ms) the engine should wait between {@link AudioSession.start} and chart's note-zero timing. The web
   *  backend doesn't fill an output buffer before playback starts (Web Audio handles its own ring), so the default
   *  `0` is fine; exposed for parity with the engine's contract. */
  chartStartDelayMs?: number;
  /**
   * The output latency (seconds) to compensate (`runtime/output-latency.ts`), read once as the play starts
   * ({@link AudioSession.start}) and held for the session. The clock {@link AudioSession.getClockState} reports runs this
   * far behind `currentTime`, on the time the speakers play, while the sounds stay scheduled on `currentTime`: a sound
   * the engine schedules for its clock's `t` goes out at context time `t` and is heard when that clock reads `t`. The
   * chart starts this much later ({@link AudioSession.chartStartDelayMs}), so its first sounds are not scheduled in the
   * past. Omitted or 0: the clock is `currentTime`.
   */
  getOutputDelaySeconds?: () => number;
  /** Human-readable label surfaced on the engine's "Audio backend: ..." log line. Defaults to `'web-audio'`. */
  backendLabel?: string;
  /**
   * Closure that returns the chart's t=0 on the audio-context clock — i.e. the value the host's renderer treats
   * as `audioContextStartTime`. Used by {@link AudioSession.getClockState} to keep the engine's playback clock in
   * lock-step with the renderer's `currentSeconds()` calculation, so judges fire exactly when the note hits the
   * judgment line. Returning `0` (the default when omitted) makes the session report the absolute audio-context
   * time, which matches the legacy "engine owns its own playback clock" flow but causes a per-chart drift between
   * renderer and judge if the host's renderer references a different anchor.
   */
  getChartStartContextTime?: () => number;
  /**
   * The playback rate of every sample (`resolveSamplePlaybackRate`): the play tempo when a tempo change moves the pitch,
   * 1 when the samples were stretched to it. A NONSTOP stage's rate multiplies with it. Defaults to 1.
   */
  playbackRate?: number;
  /**
   * {@link playbackRate} is the play tempo (`pitch` mode), so a live tempo change ({@link AudioSession.setTempo}) sets it:
   * samples started afterwards play at the new tempo, and the ones still playing glide to it. Without it (keep pitch,
   * where the samples were stretched to the tempo they load at) the samples' rate ignores tempo changes.
   */
  playbackRateFollowsTempo?: boolean;
  /**
   * The play tempo the chart starts at (chart seconds per second): how far into a sample a sound started partway begins
   * (`triggerEventAt`), and when a NONSTOP stage's fades fall on the audio clock. Defaults to {@link playbackRate} when
   * it follows the tempo, else 1.
   */
  tempo?: number;
  /**
   * Crossfades each seek over this many seconds: the sounds of the old position that already started fade out, while
   * the ones the new position starts partway (still ringing there) fade in, instead of stopping or starting at once.
   * The sounds the new position starts on time play at full volume from the first, and the old position's sounds that
   * were queued but had not started yet do not play. A PRACTICE play's loop (#949) goes back to its start with a seek,
   * so its range comes round again smoothly with its first beat whole. Absent or 0: no fades.
   */
  seekCrossfadeSeconds?: number;
  /**
   * beatoraja's GUIDE SE: the decoded sound of each judgment. With any, the session plays the judgment's on the key
   * bus as the engine judges ({@link AudioSession.playGuideSound}), at the key volume like a keysound; without, the
   * session has no `playGuideSound`.
   */
  guideSounds?: ReadonlyMap<GuideSound, AudioBuffer>;
}

/**
 * A crossfade's gains, before each bus mixer, so one position's voices fade together: `key` / `bgm` for the voices it
 * starts on time, open from the first, and `partwayKey` / `partwayBGM` for those it starts partway, which fade in.
 */
interface CrossfadeGeneration {
  readonly key: GainNode;
  readonly bgm: GainNode;
  readonly partwayKey: GainNode;
  readonly partwayBGM: GainNode;
}

/** Every gain of a crossfade generation. */
function crossfadeGains(generation: CrossfadeGeneration): GainNode[] {
  return [generation.key, generation.bgm, generation.partwayKey, generation.partwayBGM];
}

/** Whether `handle` was queued to start after `now` on the audio clock and has not started yet. */
function isQueued(handle: { readonly startContextSeconds?: number }, now: number): boolean {
  return handle.startContextSeconds !== undefined && handle.startContextSeconds > now + 1e-6;
}

/**
 * Moves `param` from where it is now to `target` over `seconds` from `now` in a straight line, cancelling what was
 * scheduled after now so a fade that starts mid-fade does not jump.
 */
export function rampGainTo(param: AudioParam, target: number, now: number, seconds: number): void {
  param.cancelScheduledValues?.(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(target, now + Math.max(0, seconds));
}

/**
 * Extension of the engine's {@link AudioSession} contract that exposes the web-only "schedule a sample at a precise
 * audio-context time" affordance. Web Audio's `BufferSource.start(when)` lets us pre-schedule BGM cues sample-
 * accurately up to ~0.5s ahead, which is dramatically tighter than the per-frame `triggerEvent` cadence the engine
 * uses on the TUI side. Hosts that drive their own per-frame BGM look-ahead call {@link scheduleEvent} instead of
 * `triggerEvent` so the buffer is queued at the right audio-context timestamp rather than firing immediately.
 */
export interface WebAudioSession extends AudioSession {
  /**
   * Schedules `event`'s associated `#WAVxx` slot to start at `audioContextStartSeconds` (the absolute time on the
   * `AudioContext.currentTime` clock — usually computed by the host as `chartStartContextTime + chartSeconds`).
   *
   * Routing rules and `#WAVCMD` gain handling are identical to {@link AudioSession.triggerEvent}; only the start
   * timing differs. When `audioContextStartSeconds` is in the past the buffer fires immediately (Web Audio's
   * `start(when)` semantics), so a host that polls on a slightly-late tick won't drop the cue.
   */
  scheduleEvent: (event: BeMusicEvent, audioContextStartSeconds: number) => void;
  /**
   * Starts `event`'s sound (or applies its `#xxx97` / `#xxx98` volume) at `outputSeconds` on the clock `getClockState`
   * reports, the context's from the chart's start: the engine queues the chart's realtime sounds
   * {@link WEB_AUDIO_SCHEDULE_AHEAD_SECONDS} ahead and this places each at its due time.
   */
  scheduleEventAt: NonNullable<AudioSession['scheduleEventAt']>;
}

/**
 * The gains each seek position's voices go through while seek crossfades are on: a seek fades the old position out
 * under the new one. `stop` stops a voice, at once or at the given audio-clock time.
 */
function createCrossfadeGenerations(
  audioContext: BaseAudioContext,
  audioBus: AudioBusHandle,
  crossfadeSeconds: number,
  stop: (handle: WebAudioSourceHandle, stopAt?: number) => void,
): {
  /** The gain a voice bound for `bus` goes through: its position's, or `bus` itself while no crossfade is open. */
  route(bus: AudioNode, partway: boolean): AudioNode;
  open(): void;
  close(voices: readonly WebAudioSourceHandle[]): void;
  dispose(): void;
} {
  let generation: CrossfadeGeneration | undefined;
  /** Opens the gains for a new position: those of its on-time voices at once, those of its partway ones fading in. */
  const open = (): void => {
    const now = audioContext.currentTime;
    const open = (mixer: GainNode, fadeIn: boolean): GainNode => {
      const gain = audioContext.createGain();
      gain.connect(mixer);
      if (fadeIn) {
        gain.gain.value = 0;
        rampGainTo(gain.gain, 1, now, crossfadeSeconds);
      }
      return gain;
    };
    generation = {
      key: open(audioBus.keyMixer, false),
      bgm: open(audioBus.bgmMixer, false),
      partwayKey: open(audioBus.keyMixer, true),
      partwayBGM: open(audioBus.bgmMixer, true),
    };
  };
  /** Fades the position playing out over the crossfade, stopping its voices and dropping its gains at the end. */
  const close = (voices: readonly WebAudioSourceHandle[]): void => {
    const closing = generation;
    generation = undefined;
    const now = audioContext.currentTime;
    const endAt = now + crossfadeSeconds;
    const gains = closing === undefined ? [] : crossfadeGains(closing);
    for (const gain of gains) rampGainTo(gain.gain, 0, now, crossfadeSeconds);
    // A voice queued ahead of the audio clock that has not started belongs past the old position: it never plays.
    for (const handle of voices) stop(handle, isQueued(handle, now) ? undefined : endAt);
    if (closing === undefined) return;
    setTimeout(
      () => {
        for (const gain of gains) {
          try {
            gain.disconnect();
          } catch {
            // Already disconnected, or the context closed first.
          }
        }
      },
      crossfadeSeconds * 1000 + 50,
    );
  };

  return {
    route(bus, partway) {
      if (generation === undefined) return bus;
      if (bus === audioBus.keyMixer) return partway ? generation.partwayKey : generation.key;
      if (bus === audioBus.bgmMixer) return partway ? generation.partwayBGM : generation.bgm;
      return bus;
    },
    open,
    close,
    dispose() {
      for (const gain of generation === undefined ? [] : crossfadeGains(generation)) {
        try {
          gain.disconnect();
        } catch {
          // Already disconnected, or the context closed first.
        }
      }
      generation = undefined;
    },
  };
}

/** Whether `event` changes a `#xxx97` / `#xxx98` volume instead of playing a sample. */
function isDynamicVolumeEvent(event: BeMusicEvent): boolean {
  return isBmsBGMVolumeChangeChannel(event.channel) || isBMSKeyVolumeChangeChannel(event.channel);
}

/**
 * The buffer each WAV slot plays: the decoded sample, or one prepared for the slot's EXWAV playback modifiers, made once
 * and kept until `clear`.
 */
function createSampleBufferCache(context: WebAudioSessionContext): {
  get(path: string, key: string): AudioBuffer | undefined;
  clear(): void;
} {
  const { audioContext, decodedSamples } = context;
  const chart = context.resolvedChart.source;
  const playbackModifiers = collectBmsWAVPlaybackModifiers(chart);
  const preparedBuffers = new Map<string, AudioBuffer>();
  const get = (path: string, key: string): AudioBuffer | undefined => {
    const cacheKey = decodedSampleKey(path, key);
    const prepared = decodedSamples.get(cacheKey) ?? preparedBuffers.get(cacheKey);
    if (prepared) return prepared;
    const raw = decodedSamples.get(decodedSampleKey(path));
    const modifiers = playbackModifiers.get(key);
    if (!raw || !modifiers) return raw;
    if (modifiers.frequencyHz !== undefined && !context.nativeSampleRates?.has(decodedSampleKey(path))) {
      throw new Error(
        'EXWAV frequency requires a prepared slot buffer or nativeSampleRates for externally decoded audio',
      );
    }
    const buffer = prepareWAVPlaybackBuffer(
      audioContext,
      raw,
      modifiers,
      context.nativeSampleRates?.get(decodedSampleKey(path)),
    );
    preparedBuffers.set(cacheKey, buffer);
    return buffer;
  };
  return { get, clear: () => preparedBuffers.clear() };
}

/** The session's playback state that its steps share: the rates in force and whether it was disposed. */
interface SessionPlaybackState {
  /** The playback rate of every sample (`WebAudioSessionContext.playbackRate`); a live tempo change may move it. */
  basePlaybackRate: number;
  /** The play tempo in force: chart seconds per second of the audio clock. */
  tempo: number;
  disposed: boolean;
}

/** The voices a session tracks, for retriggers, `stopChannel`, seeks and `dispose`. */
interface VoiceTracker {
  /** The most recent source of each voice (`createSoundVoiceResolver`), which the next sound of the voice cuts. */
  readonly byVoice: Map<string, WebAudioSourceHandle>;
  readonly bySlice: Map<string, WebAudioSourceHandle>;
  /** Active BufferSource per BMS channel (lane). Populated for player-input lanes so `stopChannel` can silence the
   *  most recent keysound when the engine releases an LN early. */
  readonly byChannel: Map<string, WebAudioSourceHandle>;
  readonly sources: Set<WebAudioSourceHandle>;
}

function createVoiceTracker(): VoiceTracker {
  return { byVoice: new Map(), bySlice: new Map(), byChannel: new Map(), sources: new Set() };
}

/** Drops the tracking of every voice; the voices themselves play on unless stopped first. */
function forgetAllVoices(voices: VoiceTracker): void {
  voices.byVoice.clear();
  voices.bySlice.clear();
  voices.byChannel.clear();
  voices.sources.clear();
}

/** Drops the tracking of one voice. */
function forgetSource(voices: VoiceTracker, handle: WebAudioSourceHandle): void {
  voices.sources.delete(handle);
  for (const [voice, active] of voices.byVoice) {
    if (active === handle) voices.byVoice.delete(voice);
  }
  for (const [slice, active] of voices.bySlice) {
    if (active === handle) voices.bySlice.delete(slice);
  }
  for (const [channel, active] of voices.byChannel) {
    if (active === handle) voices.byChannel.delete(channel);
  }
}

function disconnectSource(handle: WebAudioSourceHandle): void {
  try {
    handle.node.disconnect();
  } catch {
    // Already disconnected / context closed — both terminal states.
  }
  if (handle.gain !== undefined) {
    try {
      handle.gain.disconnect();
    } catch {
      // Same as above; source cleanup is best-effort.
    }
  }
  for (const node of handle.balance ?? []) {
    try {
      node.disconnect();
    } catch {
      // Same as above.
    }
  }
}

/** How fast a sample plays for its NONSTOP stage (FIT); 1 outside a stitched chart. */
function stageRateOf(stageMixer: WebAudioStageMixer | undefined, sampleKey: string): number {
  const stage = stageMixer?.stageOf(sampleKey);
  return stage === undefined ? 1 : stageMixer!.rate(stage);
}

/** A trigger's own rate (an LRX note's `frq`); 1 for any other. */
function voiceRateOf(slice: WebAudioSessionSlicePlayback | undefined): number {
  return slice?.rate !== undefined && slice.rate > 0 ? slice.rate : 1;
}

function sliceRateOf(stageMixer: WebAudioStageMixer | undefined, sampleKey: string): number {
  const stage = stageMixer?.stageOf(sampleKey);
  return stage === undefined ? 1 : (stageMixer?.sliceRate?.(stage) ?? 1);
}

/**
 * Puts an LRX note's stereo balance between a voice and `bus`: the far channel attenuated, the near one left alone.
 * Returns the node the voice connects to and the balance nodes, or `bus` itself when the balance is centred.
 */
export function connectStereoBalance(
  audioContext: BaseAudioContext,
  bus: AudioNode,
  pan: number,
): { output: AudioNode; balance: AudioNode[] | undefined } {
  const { left, right } = resolveStereoBalance(pan);
  if (left === 1 && right === 1) return { output: bus, balance: undefined };
  const splitter = audioContext.createChannelSplitter(2);
  const merger = audioContext.createChannelMerger(2);
  const leftGain = audioContext.createGain();
  const rightGain = audioContext.createGain();
  leftGain.gain.value = left;
  rightGain.gain.value = right;
  splitter.connect(leftGain, 0);
  splitter.connect(rightGain, 1);
  leftGain.connect(merger, 0, 0);
  rightGain.connect(merger, 0, 1);
  merger.connect(bus);
  return { output: splitter, balance: [splitter, leftGain, rightGain, merger] };
}

/**
 * Where in its buffer a voice plays: the slice's offset and length (at the stage's slice rate) moved on by `elapsed`
 * buffer seconds, clamped to the buffer, and the fades it plays with.
 */
function resolveVoiceWindow(
  buffer: AudioBuffer,
  slice: WebAudioSessionSlicePlayback | undefined,
  elapsed: number,
  sliceRate: number,
): { offsetSeconds: number; durationSeconds: number | undefined; envelope: SampleSliceEnvelope } {
  const offsetSeconds = clampSampleOffset((slice?.offsetSeconds ?? 0) / sliceRate + elapsed, buffer.duration);
  const durationSeconds = clampSampleDuration(
    slice?.durationSeconds !== undefined ? slice.durationSeconds / sliceRate - elapsed : undefined,
    buffer.duration,
    offsetSeconds,
  );
  // An LRX note's attack only applies from its start; a seek past it plays on at full level.
  const envelope = resolveSampleVoiceEnvelope(
    offsetSeconds,
    durationSeconds,
    buffer.duration,
    SAMPLE_SLICE_FADE_SECONDS,
    elapsed > 0 ? 0 : (slice?.attackSeconds ?? 0),
    slice?.releaseSeconds ?? 0,
  );
  return { offsetSeconds, durationSeconds, envelope };
}

/** Applies a `#xxx97` / `#xxx98` volume change, at once or from `audioContextSeconds` on the audio clock. */
function applyDynamicVolume(
  dynamicGains: DynamicGainSchedule,
  audioContext: BaseAudioContext,
  event: BeMusicEvent,
  audioContextSeconds?: number,
): void {
  const gain = parseBMSDynamicVolumeGain(event.value);
  if (gain === undefined) return;
  const clamped = Math.max(0, Math.min(1, gain));
  const now = audioContext.currentTime;
  dynamicGains.settle(now);
  // Due ahead of the audio clock: it applies to the voices that start from then (`dynamicGains.gainAt`).
  if (audioContextSeconds !== undefined && audioContextSeconds > now + 1e-6) {
    const bgm = isBmsBGMVolumeChangeChannel(event.channel);
    if (!bgm && !isBMSKeyVolumeChangeChannel(event.channel)) return;
    dynamicGains.queue(bgm, audioContextSeconds, clamped);
    return;
  }
  // BGM channel = `97`, key channel = `98`. The dispatcher already gated on
  // `isBMSDynamicVolumeChangeChannel(event.channel)` so one of the two predicates must match — but we still branch
  // explicitly so an unrecognized future channel doesn't accidentally retarget the wrong side. The stored gain is
  // consumed by `buildSourceNode` for subsequently triggered voices only — never written to the live bus mixers,
  // so in-flight voices keep the level they started with (docs/bms-spec.md「#xxx97 / #xxx98」).
  if (isBmsBGMVolumeChangeChannel(event.channel)) {
    dynamicGains.set(true, clamped);
  } else if (isBMSKeyVolumeChangeChannel(event.channel)) {
    dynamicGains.set(false, clamped);
  }
}

/** The session's `playGuideSound`, or `undefined` without guide sounds. */
function createGuideSoundPlayer(
  audioContext: BaseAudioContext,
  audioBus: AudioBusHandle,
  guideSounds: ReadonlyMap<GuideSound, AudioBuffer> | undefined,
): ((sound: GuideSound) => void) | undefined {
  if (guideSounds === undefined || guideSounds.size === 0) return undefined;
  return (sound: GuideSound): void => {
    const buffer = guideSounds.get(sound);
    if (buffer === undefined) return;
    // Straight to the key bus, at once: a guide sound is no chart sample, so it has no lane to stop it, no
    // `#WAVCMD` gain and no tempo rate.
    const node = audioContext.createBufferSource();
    node.buffer = buffer;
    node.connect(audioBus.keyMixer);
    node.start();
  };
}

/**
 * The session's chart sample voices: builds, starts, retriggers and stops the sources of the chart's samples per the
 * routing rules of {@link createWebAudioSession}.
 */
function createSampleVoices(
  context: WebAudioSessionContext,
  state: SessionPlaybackState,
  voices: VoiceTracker,
  sampleBuffers: ReturnType<typeof createSampleBufferCache>,
  dynamicGains: DynamicGainSchedule,
  crossfades: ReturnType<typeof createCrossfadeGenerations>,
): {
  stopSource: (handle: WebAudioSourceHandle, stopAt?: number) => void;
  playSampleEvent: (event: BeMusicEvent, audioContextStartSeconds?: number, elapsedSeconds?: number) => void;
} {
  const {
    audioContext,
    audioBus,
    resolvedChart,
    wavCmdVolumeMultipliers,
    bmsonSlicePlayback,
    synthesizedSamples,
    stageMixer,
  } = context;
  const chart = resolvedChart.source;
  const voiceOf = createSoundVoiceResolver(resolvedChart);
  const sampleIdBase = resolveIdBase(chart);
  const wavResources = resolveBmsWAVResources(chart);
  const midiBuffers = new Map((context.midiFiles ?? []).map(({ event, buffer }) => [event, buffer]));
  /** The buffer rendered for `event` itself, which comes before its slot's decoded sample. */
  const renderedBuffer = (event: BeMusicEvent): AudioBuffer | undefined =>
    synthesizedSamples?.get(event) ?? midiBuffers.get(event);

  /**
   * How far into its sample a sound that started `elapsedSeconds` of chart time ago is: the time it has played, at the
   * rate it plays (the session's rate times its NONSTOP stage's), over the tempo the chart runs at. With pitch the rate
   * is the tempo, so a chart second is a stage-rate second of the sample; with kept pitch the samples were stretched to
   * the tempo and play at rate 1, so it is `1 / tempo` of one.
   */
  const elapsedInBuffer = (sampleKey: string, elapsedSeconds: number): number =>
    (elapsedSeconds * state.basePlaybackRate * stageRateOf(stageMixer, sampleKey)) / state.tempo;

  const resolveSamplePath = (event: BeMusicEvent): { sampleKey: string; path: string } | undefined => {
    // A MIDI file has no slot: its event's value is its key.
    if (midiBuffers.has(event)) return { sampleKey: event.value, path: '' };
    const sampleKey = normalizeObjectKey(event.value, sampleIdBase, chart.sourceFormat === 'bmson');
    const path = wavResources[sampleKey];
    if (typeof path !== 'string') return undefined;
    return { sampleKey, path };
  };

  /**
   * Builds + parents a `BufferSourceNode` to the appropriate mixer with the `#WAVCMD` per-slot gain and the current
   * `#xxx97` / `#xxx98` dynamic gain spliced in. Returns `undefined` when the slot has no decoded buffer (chart
   * referenced an asset we never loaded, e.g. a missing file).
   */
  const buildSourceNode = (
    sampleKey: string,
    path: string,
    bus: AudioNode,
    dynamicGain: number,
    withGainNode: boolean,
    partway = false,
    voice?: WebAudioSessionSlicePlayback,
    rendered?: AudioBuffer,
  ): WebAudioSourceHandle | undefined => {
    const buffer = rendered ?? sampleBuffers.get(path, sampleKey);
    if (!buffer) return undefined;
    const node = audioContext.createBufferSource();
    node.buffer = buffer;
    const stage = stageMixer?.stageOf(sampleKey);
    const stageRate = stageRateOf(stageMixer, sampleKey);
    if (stage !== undefined) {
      // A stage's background voices go through its fade; the player's keysounds stay on the key bus.
      if (bus === audioBus.bgmMixer) bus = stageMixer!.bgmInput(stage) ?? bus;
    }
    // While crossfades are on, a voice goes through its position's gains.
    bus = crossfades.route(bus, partway);
    const voiceRate = voice?.rate !== undefined && voice.rate > 0 ? voice.rate : 1;
    const rate = state.basePlaybackRate * stageRate * voiceRate;
    if (rate !== 1) node.playbackRate.value = rate;
    const { output, balance } = connectStereoBalance(audioContext, bus, voice?.pan ?? 0);
    let gain: GainNode | undefined;
    const combinedGain = (wavCmdVolumeMultipliers.get(sampleKey) ?? 1) * dynamicGain * (voice?.gain ?? 1);
    if (combinedGain !== 1 || withGainNode) {
      gain = audioContext.createGain();
      gain.gain.value = combinedGain;
      node.connect(gain);
      gain.connect(output);
    } else {
      node.connect(output);
    }
    return { node, buffer, gain, stageRate: stageRate * voiceRate, ...(balance ? { balance } : {}) };
  };

  const stopSource = (handle: WebAudioSourceHandle, stopAt?: number): void => {
    const scheduledStopAt =
      typeof stopAt === 'number' && Number.isFinite(stopAt) ? Math.max(audioContext.currentTime, stopAt) : undefined;
    try {
      if (scheduledStopAt !== undefined) {
        handle.node.stop(scheduledStopAt);
      } else {
        handle.node.stop();
      }
    } catch {
      // Already stopped, never started, or context closed.
    }

    if (scheduledStopAt === undefined || scheduledStopAt <= audioContext.currentTime + 1e-6) {
      forgetSource(voices, handle);
      disconnectSource(handle);
    }
  };

  const playSampleEvent = (event: BeMusicEvent, audioContextStartSeconds?: number, elapsedSeconds = 0): void => {
    if (state.disposed) return;
    const resolved = resolveSamplePath(event);
    if (!resolved) return;
    const { sampleKey, path } = resolved;
    const voiceKey = voiceOf(event, sampleKey);
    const soundingInVoice = () => (voiceKey === undefined ? undefined : voices.byVoice.get(voiceKey));
    const slice = bmsonSlicePlayback?.get(event);
    const sliceId =
      chart.sourceFormat === 'bmson'
        ? (slice?.sliceId ?? `${sampleKey}:${event.measure}:${event.position[0] / event.position[1]}`)
        : undefined;
    if (elapsedSeconds > 0 && !isStillRinging(event, sampleKey, path, elapsedSeconds)) {
      // It has rung out, but it cut the sound of its voice or slice that started before it: that one is silent too.
      const cut = [sliceId === undefined ? undefined : voices.bySlice.get(sliceId), soundingInVoice()];
      for (const previous of cut) if (previous !== undefined) stopSource(previous);
      return;
    }
    const startAt =
      audioContextStartSeconds !== undefined
        ? Math.max(audioContext.currentTime, audioContextStartSeconds)
        : audioContext.currentTime;
    const previousSlice = sliceId === undefined ? undefined : voices.bySlice.get(sliceId);
    if (previousSlice?.startContextSeconds === startAt) return;
    dynamicGains.settle(audioContext.currentTime);

    const rendered = renderedBuffer(event);
    const buffer = rendered ?? sampleBuffers.get(path, sampleKey);
    if (!buffer) return;
    const elapsed = elapsedSeconds > 0 ? elapsedInBuffer(sampleKey, elapsedSeconds) * voiceRateOf(slice) : 0;
    const sliceRate = sliceRateOf(stageMixer, sampleKey);
    const { offsetSeconds, durationSeconds, envelope } = resolveVoiceWindow(buffer, slice, elapsed, sliceRate);
    const hasEnvelope = envelope.fadeIn > 0 || envelope.fadeOut > 0;

    const channel = normalizeChannel(event.channel);
    const isPlayerLane = playsAtKeysoundVolume(channel, event);
    const bus = isPlayerLane ? audioBus.keyMixer : audioBus.bgmMixer;
    const built = buildSourceNode(
      sampleKey,
      path,
      bus,
      dynamicGains.gainAt(!isPlayerLane, startAt),
      hasEnvelope,
      elapsedSeconds > 0,
      slice,
      rendered,
    );
    if (!built) return;
    const { node } = built;

    node.onended = (): void => {
      forgetSource(voices, built);
      disconnectSource(built);
    };
    // Scheduled BGM cues clamp to "now" so a slightly-late polling tick still fires immediately rather than
    // throwing for a past timestamp; player-input keysounds and immediate triggers go through the no-`when` path.
    // A voice queued to start after this one (a sound scheduled ahead, then a press) cuts this one when it starts and
    // stays the latest: the sounds of a voice or slice cut each other in the order they sound, not the order queued.
    let cutAt: number | undefined;
    const retrigger = (previous: WebAudioSourceHandle | undefined): boolean => {
      if (previous === undefined) return true;
      if (isQueued(previous, startAt)) {
        cutAt = Math.min(cutAt ?? Infinity, previous.startContextSeconds!);
        return false;
      }
      stopSource(previous, startAt);
      return true;
    };
    const latestOfSlice = retrigger(previousSlice);
    const latestOfVoice = retrigger(soundingInVoice());
    if (hasEnvelope && built.gain) {
      scheduleSliceEnvelope(
        built.gain.gain,
        startAt,
        durationSeconds,
        envelope,
        state.basePlaybackRate * built.stageRate,
      );
    }
    // A cut slice rings on past its end while it fades out.
    startSampleNode(
      node,
      startAt,
      offsetSeconds,
      durationSeconds === undefined ? undefined : durationSeconds + envelope.fadeOut,
    );

    voices.sources.add(built);
    built.startContextSeconds = startAt;
    if (cutAt !== undefined) stopSource(built, cutAt);
    if (voiceKey !== undefined && latestOfVoice) voices.byVoice.set(voiceKey, built);
    if (sliceId !== undefined && latestOfSlice) voices.bySlice.set(sliceId, built);
    if (isPlayerLane) voices.byChannel.set(channel, built);
  };

  /** Whether `event`'s sound, started `elapsedSeconds` ago, still has something left to play. */
  const isStillRinging = (event: BeMusicEvent, sampleKey: string, path: string, elapsedSeconds: number): boolean => {
    const buffer = renderedBuffer(event) ?? sampleBuffers.get(path, sampleKey);
    if (!buffer) return false;
    const slice = bmsonSlicePlayback?.get(event);
    const sliceRate = sliceRateOf(stageMixer, sampleKey);
    const start = (slice?.offsetSeconds ?? 0) / sliceRate;
    const end = Math.min(
      slice?.durationSeconds !== undefined
        ? start + slice.durationSeconds / sliceRate + (slice.releaseSeconds ?? 0)
        : buffer.duration,
      buffer.duration,
    );
    return start + elapsedInBuffer(sampleKey, elapsedSeconds) * voiceRateOf(slice) < end;
  };

  return { stopSource, playSampleEvent };
}

/**
 * Web Audio API implementation of the engine's {@link AudioSession} contract. Sole purpose is to plug a browser
 * runtime into the same judge / fallback / LN logic the TUI uses, so the web (Pixi) view doesn't need to keep its
 * own copy of the BMS sample triggering rules.
 *
 * Routing rules (mirror what the engine's TUI session does on Node):
 *
 * - **Player input lanes (`#xxx11..#xxx29` minus volume channels)** — route through `audioBus.keyMixer` so the
 *   key-bus compressor sees the input transient stream.
 * - **Auto-triggered lane sounds (`#xxx01`, `#xxx51..#xxx69` LN-start, `#xxx07` POOR BGA, etc.)** — route through
 *   `audioBus.bgmMixer` so the BGM bed shares the BGM compressor.
 * - **`#xxx97` / `#xxx98` dynamic volume events** — update the session's current BGM / key dynamic gain. Per
 *   docs/bms-spec.md「#xxx97 / #xxx98」, the new level applies as the initial gain of voices triggered from that
 *   point on; already-playing voices keep the gain they started with (mirrors the engine's Node mixer behavior).
 * - **`#xxxD0` / `#xxxE0` (landmine explosions)** — route through `bgmMixer` (the engine fires these via
 *   `triggerEvent` on landmine hit; the explosion is BGM-style, not the player's keysound).
 *
 * **bmson slices** — each pulse plays its own source window. Different slices of one stem may overlap; simultaneous
 * uses of one slice share a voice. `c` selects the window's offset and never suppresses a later slice's trigger.
 *
 * **Channel-targeted stop** (`stopChannel`) — when the engine retires an LN early (LNMODE 1 grace expired, LNMODE 2/3
 * mid-hold release), it expects the session to silence the keysound on that lane. The session keeps a per-channel map
 * of the most recent `BufferSourceNode` triggered for that channel and calls `node.stop()` when asked.
 */
export function createWebAudioSession(context: WebAudioSessionContext): WebAudioSession {
  const { audioContext, audioBus, stageMixer } = context;
  const resolveChartStartContextTime = context.getChartStartContextTime ?? (() => 0);
  const basePlaybackRate = context.playbackRate !== undefined && context.playbackRate > 0 ? context.playbackRate : 1;
  const state: SessionPlaybackState = {
    basePlaybackRate,
    tempo:
      context.tempo !== undefined && Number.isFinite(context.tempo) && context.tempo > 0
        ? context.tempo
        : context.playbackRateFollowsTempo === true
          ? basePlaybackRate
          : 1,
    disposed: false,
  };
  /** Where the chart was on the audio clock at the last start, seek or tempo change: chart second `chart` at `context`. */
  let anchor: { context: number; chart: number } | undefined;
  /** The chart second the audio clock reads now, from the last anchor at the tempo in force (paused: the context holds). */
  const chartSecondsNow = (): number | undefined =>
    anchor === undefined ? undefined : anchor.chart + (audioContext.currentTime - anchor.context) * state.tempo;
  /** The output latency the clock runs behind `currentTime` (`getOutputDelaySeconds`), set as the session starts. */
  let outputDelaySeconds = 0;
  /**
   * Re-anchors the chart at `chartSeconds` at context time `now` (default: `currentTime`) and moves a NONSTOP chart's
   * fades to fall where the chart now runs.
   */
  const anchorChartAt = (chartSeconds: number, now = audioContext.currentTime): void => {
    anchor = { context: now, chart: chartSeconds };
    stageMixer?.retime?.(chartSeconds, (seconds) => now + (seconds - chartSeconds) / state.tempo);
  };
  const sampleBuffers = createSampleBufferCache(context);
  const voices = createVoiceTracker();
  let paused = false;
  let started = false;
  // `#xxx97` / `#xxx98` current dynamic gains. Spec (docs/bms-spec.md「#xxx97 / #xxx98」): a volume change applies to
  // voices triggered from that point on; already-playing voices are untouched. The gain is therefore captured
  // per-voice at build time instead of being written onto the shared bus mixers.
  const dynamicGains = createDynamicGainSchedule();
  const crossfadeSeconds =
    context.seekCrossfadeSeconds !== undefined && Number.isFinite(context.seekCrossfadeSeconds)
      ? Math.max(0, context.seekCrossfadeSeconds)
      : 0;
  const crossfades = createCrossfadeGenerations(audioContext, audioBus, crossfadeSeconds, (handle, stopAt) =>
    stopSource(handle, stopAt),
  );
  const { stopSource, playSampleEvent } = createSampleVoices(
    context,
    state,
    voices,
    sampleBuffers,
    dynamicGains,
    crossfades,
  );

  const applyDynamicVolumeEvent = (event: BeMusicEvent, audioContextSeconds?: number): void => {
    if (state.disposed) return;
    applyDynamicVolume(dynamicGains, audioContext, event, audioContextSeconds);
  };

  const playGuideSound = createGuideSoundPlayer(audioContext, audioBus, context.guideSounds);
  return {
    ...(playGuideSound !== undefined ? { playGuideSound } : {}),
    ...(context.midiFiles !== undefined && context.midiFiles.length > 0 ? { backgroundSounds: context.midiFiles } : {}),
    backendLabel: context.backendLabel ?? 'web-audio',
    // The engine reads it after `start`: the output latency is in it from then on.
    get chartStartDelayMs(): number {
      return (context.chartStartDelayMs ?? 0) + outputDelaySeconds * 1000;
    },
    start: (chartStartSeconds = 0): void => {
      // Defensive — repeat starts are a no-op so a host that re-invokes `start()` after pause / resume doesn't reset
      // the active-source tracking (which would lose `stopChannel` reach to in-flight LN samples).
      if (started) return;
      started = true;
      const delay = context.getOutputDelaySeconds?.() ?? 0;
      outputDelaySeconds = Number.isFinite(delay) && delay > 0 ? delay : 0;
      // The chart runs from here (after the backend's own start delay), from second 0 or the second before it the play
      // starts at: a NONSTOP chart's fades fall from here.
      const delaySeconds = (context.chartStartDelayMs ?? 0) / 1000;
      anchorChartAt(delaySeconds > 0 ? chartStartSeconds - delaySeconds * state.tempo : chartStartSeconds);
      if (crossfadeSeconds > 0) crossfades.open();
    },
    pause: (): void => {
      if (paused) return;
      paused = true;
      void audioContext.suspend?.().catch(() => undefined);
    },
    resume: (): void => {
      if (!paused) return;
      paused = false;
      void audioContext.resume?.().catch(() => undefined);
    },
    /**
     * Reports the chart's elapsed audio-context time so the engine's playback clock locks to the same reference
     * the renderer's `currentSeconds()` is using. Without this, the engine's default
     * `createPerformancePlaybackClockSource` would tick on `performance.now()` minus its own internal start
     * stamp — which drifts from the audio-context clock by however long the engine took to set up between the
     * host setting its `audioContextStartTime` and the engine entering its tick loop. The drift is small (tens
     * of ms) but enough to push judges off the visual judgment line by a couple of frames.
     */
    getClockState: () => {
      const chartStart = resolveChartStartContextTime();
      const contextSeconds = audioContext.currentTime - chartStart;
      // The time the speakers play: `currentTime` less the output latency.
      const outputSeconds = Math.max(0, contextSeconds - outputDelaySeconds);
      // We don't actually buffer ahead on the web (Web Audio's BufferSource handles its own scheduling), so the
      // scheduled head matches the output head. Reporting the same value lets the engine's
      // `createAudioPlaybackClockSource` short-circuit its `Math.max` between the two.
      // The write head runs ahead: the engine queues the chart's realtime sounds that early and `scheduleEventAt`
      // starts each at its due time (`WEB_AUDIO_SCHEDULE_AHEAD_SECONDS`).
      // The sounds go out on `currentTime`, so the write head is that far ahead of the output clock too.
      return { outputSeconds, scheduledSeconds: Math.max(0, contextSeconds) + WEB_AUDIO_SCHEDULE_AHEAD_SECONDS };
    },
    finish: async (): Promise<void> => {
      // Engine finished playback gracefully — let any tail samples ring out naturally. Drop our tracking so a
      // post-finish `stopChannel` (defensive) doesn't try to silence an already-cleaned source.
      forgetAllVoices(voices);
    },
    dispose: async (): Promise<void> => {
      if (state.disposed) return;
      state.disposed = true;
      // Hard-stop every still-playing source so they don't survive into the next chart's bus and bleed audio. The
      // engine's dispose path runs after `finish` (the abort variant) — the source set is empty in the graceful
      // path so this loop is a no-op there.
      for (const handle of Array.from(voices.sources)) {
        stopSource(handle);
      }
      forgetAllVoices(voices);
      sampleBuffers.clear();
      crossfades.dispose();
    },
    triggerEvent: (event: BeMusicEvent): void => {
      // Dynamic volume changes (`#xxx97` / `#xxx98`) reach the session through the same `triggerEvent` channel as
      // sample plays — the engine batches all realtime audio into one stream — so we branch on the channel here.
      if (isDynamicVolumeEvent(event)) {
        applyDynamicVolumeEvent(event);
        return;
      }
      playSampleEvent(event);
    },
    triggerEventAt: (event: BeMusicEvent, offsetSeconds: number): void => {
      if (isDynamicVolumeEvent(event)) {
        applyDynamicVolumeEvent(event);
        return;
      }
      playSampleEvent(event, undefined, offsetSeconds);
    },
    scheduleEvent: (event: BeMusicEvent, audioContextStartSeconds: number): void => {
      // Scheduled cues are exclusively BGM-style triggers (player input is by definition immediate), so we don't
      // expect dynamic volume events to arrive here — but route them through the same handler if they ever do so a
      // misuse doesn't silently drop the event.
      if (isDynamicVolumeEvent(event)) {
        applyDynamicVolumeEvent(event);
        return;
      }
      playSampleEvent(event, audioContextStartSeconds);
    },
    scheduleEventAt: (event: BeMusicEvent, outputSeconds: number): void => {
      // The output clock `getClockState` reports runs the output latency behind the context: a sound that goes out at
      // context time `outputSeconds` is heard when that clock reads `outputSeconds`.
      const at = resolveChartStartContextTime() + outputSeconds;
      if (isDynamicVolumeEvent(event)) {
        applyDynamicVolumeEvent(event, at);
        return;
      }
      playSampleEvent(event, at);
    },
    setTempo: (next: number): void => {
      if (state.disposed || !(Number.isFinite(next) && next > 0)) return;
      // The chart runs on at the new tempo from where it is now: a NONSTOP chart's fades move with it.
      const chartNow = chartSecondsNow();
      state.tempo = next;
      if (chartNow !== undefined) anchorChartAt(chartNow);
      if (context.playbackRateFollowsTempo !== true) return;
      state.basePlaybackRate = next;
      const now = audioContext.currentTime;
      for (const handle of voices.sources) {
        glidePlaybackRate(handle.node.playbackRate, next * handle.stageRate, now);
      }
    },
    seek: (seconds: number): void => {
      if (state.disposed) return;
      // What plays belongs to the old position; the engine starts what still rings at `seconds` partway. With
      // crossfades on, the old position fades out under the new one instead of stopping at once.
      if (crossfadeSeconds > 0 && started) {
        crossfades.close(Array.from(voices.sources));
        crossfades.open();
      } else for (const handle of Array.from(voices.sources)) stopSource(handle);
      forgetAllVoices(voices);
      // The engine applies the volume changes before `seconds` again, from the chart's start values.
      dynamicGains.reset();
      // The engine's clock, on which the chart is at `seconds` now, runs the output latency behind the context.
      anchorChartAt(seconds, audioContext.currentTime - outputDelaySeconds);
    },
    stopChannel: (channel: string): void => {
      const handle = voices.byChannel.get(normalizeChannel(channel));
      if (!handle) return;
      stopSource(handle);
    },
  };
}

/**
 * Moves a sample's playback rate to `rate` over {@link LIVE_TEMPO_RAMP_SECONDS} from `now`, so a long sample already
 * playing changes speed without a click. A bmson slice keeps its length in buffer time, so it still ends on its note.
 */
export function glidePlaybackRate(param: AudioParam, rate: number, now: number): void {
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(rate, now + LIVE_TEMPO_RAMP_SECONDS);
}

/**
 * Schedules the ramps of a bmson slice that cuts its source file (see `resolveSampleSliceEnvelope`) on the voice's
 * gain, from its level now. `lengthSeconds` and the envelope are buffer time; `rate` turns them into context time.
 * A live tempo change later glides the rate, which moves the end of a slice by a fraction of the ramp at most.
 */
export function scheduleSliceEnvelope(
  param: AudioParam,
  startAt: number,
  lengthSeconds: number | undefined,
  envelope: SampleSliceEnvelope,
  rate: number,
): void {
  const level = param.value;
  if (envelope.fadeIn > 0) {
    param.setValueAtTime(0, startAt);
    param.linearRampToValueAtTime(level, startAt + envelope.fadeIn / rate);
  }
  if (envelope.fadeOut > 0 && lengthSeconds !== undefined) {
    const endAt = startAt + lengthSeconds / rate;
    param.setValueAtTime(level, endAt);
    param.linearRampToValueAtTime(0, endAt + envelope.fadeOut / rate);
  }
}

/**
 * Clamps a bmson slice offset against the loaded buffer's duration so a misauthored offset (or one that came from a
 * trimmed take) doesn't produce a `start()` call past EOF — Web Audio would silently emit nothing in that case. Any
 * non-finite / negative input collapses to 0 so the historical "play from t=0" behavior stays the default fallback.
 *
 * Exported for test parity with the inlined version that {@link createWebAudioSession} uses internally.
 */
export function clampSampleOffset(offsetSeconds: number | undefined, bufferDuration: number): number {
  if (typeof offsetSeconds !== 'number' || !Number.isFinite(offsetSeconds) || offsetSeconds <= 0) {
    return 0;
  }
  if (offsetSeconds >= bufferDuration) {
    return Math.max(0, bufferDuration - 1e-3);
  }
  return offsetSeconds;
}

/**
 * Caps a bmson slice duration against the loaded buffer's tail so the slice playback doesn't overshoot the file.
 * Returns `undefined` when no duration was authored — the caller then lets the buffer source play to its natural end
 * (matching BMS-style "trigger plays the whole sample" semantics).
 */
export function clampSampleDuration(
  durationSeconds: number | undefined,
  bufferDuration: number,
  offsetSeconds: number,
): number | undefined {
  if (typeof durationSeconds !== 'number' || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return undefined;
  }
  const remaining = Math.max(0, bufferDuration - offsetSeconds);
  if (remaining <= 0) {
    return undefined;
  }
  return Math.min(durationSeconds, remaining);
}

/**
 * Wraps `AudioBufferSourceNode.start` so the offset / duration arguments only get supplied when meaningful — Web Audio
 * differentiates `start(when)` (whole buffer) from `start(when, offset)` (seek) from `start(when, offset, duration)`
 * (seek + cap), and we want to match the historical behavior for the two- and three-arg cases when slicing isn't in
 * play.
 *
 * `when` of `undefined` calls `start()` (immediate); a finite value calls `start(when)` (scheduled).
 */
export function startSampleNode(
  node: AudioBufferSourceNode,
  when: number | undefined,
  offsetSeconds: number,
  durationSeconds: number | undefined,
): void {
  const hasOffset = offsetSeconds > 0;
  const hasDuration = typeof durationSeconds === 'number';
  if (when !== undefined) {
    if (hasDuration) {
      node.start(when, offsetSeconds, durationSeconds);
    } else if (hasOffset) {
      node.start(when, offsetSeconds);
    } else {
      node.start(when);
    }
    return;
  }
  if (hasDuration) {
    node.start(0, offsetSeconds, durationSeconds);
  } else if (hasOffset) {
    node.start(0, offsetSeconds);
  } else {
    node.start();
  }
}

/**
 * The key a `#WAV` path's decoded sample is cached under for {@link createWebAudioSession}: the path normalized
 * (`\\` → `/`, `.` / `..` / empty segments resolved) and lower-cased. Every host that fills `decodedSamples` uses it, so
 * `./kick.wav`, `../common/kick.wav` or a differently-cased path finds its buffer.
 */
export function decodedSampleKey(path: string, slot?: string): string {
  const key = normalizePath(path).toLowerCase();
  return slot === undefined ? key : `${key}\0slot:${slot}`;
}
