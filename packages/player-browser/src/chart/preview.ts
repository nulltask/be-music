import {
  firesBeforeTempoReversal,
  isInvisibleNoteChannel,
  resolveChart,
  resolveReferencedBmsWAVResources,
  usesMonophonicWAVPlayback,
  volWAVToLinearGain,
  type ResolvedChart,
  type TimedSampleTrigger,
} from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { runWithConcurrency, type SampleSliceEnvelope } from '@be-music/shared-utils/core';
import { chartFolderKey } from '../collection/chart-asset-key.ts';
import { loadAssetBytes, resolveChartAudioAsset } from '../collection/collection.ts';
import { resolveListedChart, type LibraryChart } from '@be-music/player-scene-model';
import type { BrowserAssetEntry, BrowserAssetSource } from '../collection/types.ts';
import { MIXER_HEADROOM_GAIN_LINEAR } from '../runtime/audio-bus.ts';
import { decodeAudioBytes } from '../runtime/audio-decode.ts';
import type { CachedChartSample, ChartSampleCache, ChartSampleLease } from '../runtime/chart-sample-cache.ts';
import type { TimeStretchAlgorithm } from '../runtime/time-stretch.ts';
import { prepareWAVPlaybackBuffer, readNativeAudioSampleRate } from '../runtime/wav-playback.ts';
import { connectStereoBalance, decodedSampleKey, scheduleSliceEnvelope } from '../runtime/web-audio-session.ts';
import { fallbackPreviewKey, previewFileKey } from './preview-continue.ts';
import { orderPreviewDecodePaths, PREVIEW_DECODE_AHEAD_CONCURRENCY } from './preview-decode.ts';
import { loadBMDSynthSamples, type BMDSynthSamples } from './bmd-synthesis.ts';
import { loadMIDIFiles, planMIDIFiles } from './midi-file.ts';
import { PreviewStretchStore } from './preview-stretch.ts';
import {
  previewVoiceRate,
  resolvePreviewSounds,
  resolvePreviewVoice,
  type PreviewSample,
  type PreviewSounds,
  resolveChartWindowCarryOver,
} from './preview-voices.ts';

/**
 * Sample-amplitude threshold below which we treat audio as silent for the leading-silence trim. Mirrors
 * `PREVIEW_SILENCE_THRESHOLD` in `packages/player-engine`'s CLI preview module — the rendered float waveform there uses the
 * same cut-off — so the web and CLI behave identically when given the same source file.
 */
const PREVIEW_SILENCE_THRESHOLD = 0.0001;

/**
 * Focus → preview-start delay, in milliseconds. Mirrors LR2's default song-select wait — the player has to leave the
 * cursor on a bar for ~1 second before the preview kicks in, which keeps a fast scroll through the list quiet rather
 * than machine-gunning every chart's intro for 50 ms each.
 *
 * Exported as a constant rather than baked into the engine so tests / hosts can reach for the "official" value without
 * hard-coding a magic number themselves.
 */
export const LR2_PREVIEW_FOCUS_DELAY_MS = 1000;

/**
 * Hard cap on the in-place chart-playback fallback (the "no `#PREVIEW` declared" branch). LR2 itself doesn't ship this
 * fallback — it just stays silent for charts without a preview audio file — but we want the user to hear *something* so
 * they can audition the chart. 30 s gives the typical chart intro + first verse without scheduling thousands of sample
 * triggers up-front.
 */
export const DEFAULT_CHART_PREVIEW_FALLBACK_DURATION_SECONDS = 30;

/**
 * Short fade used when the focused song changes or the select scene hides. Long enough to avoid an audible hard cut,
 * short enough that rapid cursor movement still feels responsive.
 */
export const CHART_PREVIEW_STOP_FADE_OUT_SECONDS: number = 0.25;

/**
 * How long the in-place fallback (no `#PREVIEW`) fades out at the end of its window, so the preview closes like a
 * preview file instead of the chart stopping mid-phrase while its long samples ring on.
 */
export const CHART_PREVIEW_FALLBACK_FADE_OUT_SECONDS: number = 3;

/**
 * How long a window preview ({@link ChartPreviewEngine.playWindow}) rings on past its end while it fades out, so a bar
 * closes without a click but the next bar's first hit stays out.
 */
export const CHART_PREVIEW_WINDOW_FADE_OUT_SECONDS: number = 0.12;

/** A stretch of a chart to sound, in chart seconds: `[startSeconds, endSeconds)`. */
export interface ChartPreviewWindow {
  readonly startSeconds: number;
  readonly endSeconds: number;
  /**
   * The play tempo the window sounds at (default 1): a play at that tempo's speed, the chart's seconds `tempo` times as
   * fast. With `keepPitch` the samples are stretched to it at their own pitch (`stretchAlgorithm`, WSOLA by default),
   * as a keep-pitch play does; otherwise they play `tempo` times as fast, the pitch following, as LR2 does.
   */
  readonly tempo?: number;
  readonly keepPitch?: boolean;
  readonly stretchAlgorithm?: TimeStretchAlgorithm;
}

export interface ChartPreviewTarget {
  chart: LibraryChart;
  source: BrowserAssetSource;
}

interface PreviewSourceHandle {
  source: AudioBufferSourceNode;
  gain: GainNode;
  /** What stands between the source and `gain`: its slice's ramps, an LRX note's balance. */
  shaping: readonly AudioNode[];
  /** The source's resting level ({@link resolveChartPreviewLevel}), which the window-end fade starts from. */
  level: number;
  stopping: boolean;
}

export interface ChartPreviewEngineOptions {
  /**
   * Override for the focus-to-start delay. Defaults to {@link LR2_PREVIEW_FOCUS_DELAY_MS}. Lower values are useful for
   * tests / debugging; production hosts should leave this at the default to match LR2.
   */
  focusDelayMs?: number;
  /**
   * Maximum duration of the in-place chart-playback fallback used when the chart has no `#PREVIEW`. Defaults to {@link
   * DEFAULT_CHART_PREVIEW_FALLBACK_DURATION_SECONDS}.
   */
  fallbackDurationSeconds?: number;
  /**
   * Whether the `#PREVIEW`-file playback should loop. Defaults to `true` so a 5-second preview wav doesn't go silent
   * after the first pass — LR2 also loops these.
   */
  loopPreviewFile?: boolean;
  /**
   * Optional callback fired when the engine actually begins audible playback for a target (after the focus delay AND
   * the asset decode). Hosts can use this to duck the select-screen BGM, log telemetry, etc. Receives the target
   * identity that started.
   */
  onPlaybackStart?: (target: ChartPreviewTarget) => void;
  /**
   * Optional callback fired when active preview playback stops — either because the engine was asked to stop, the
   * target changed, or the looped buffer was last-source-replaced. Symmetric with {@link onPlaybackStart}.
   */
  onPlaybackStop?: () => void;
  /**
   * The decoded samples of the chart played last (`AudioService.chartSamples`). The window previews read their samples
   * from it and keep what they decode in it, so a play of the chart (Start practice) and its bar auditions decode each
   * file once between them.
   */
  sampleCache?: ChartSampleCache;
}

/** The chart a window preview last sounded, with its triggers and decodes, kept for the next window of it. */
interface WindowCache {
  readonly target: ChartPreviewTarget;
  readonly resolved: ResolvedChart;
  readonly triggers: readonly TimedSampleTrigger[];
  readonly sounds: PreviewSounds;
  /** The decodes, by path. */
  readonly decodes: Map<string, Promise<CachedChartSample | undefined>>;
  /** What each slot plays: its path's decode, or one of its own with the slot's `#WAVCMD` / `#EXWAV` effects. */
  readonly slots: Map<string, Promise<WindowSlotSample | undefined>>;
  /** A `.bmd` chart's synthesized sounds, at the tempo the windows last asked for. */
  synthesis: WindowSynthesis | undefined;
  /** Samples stretched for a keep-pitch window, the bar first and the rest of the chart in the background. */
  readonly stretcher: PreviewStretchStore;
  /** The file each sample path resolves to first: what the sample cache keeps its decode under, as a play does. */
  readonly files: ReadonlyMap<string, BrowserAssetEntry>;
  /** The engine's hold on the sample cache for this chart, taken again each time the bar picker gets it ready. */
  lease: ChartSampleLease | undefined;
  /** Bumped to stop decoding ahead ({@link ChartPreviewEngine.prepareWindows}); a run goes on while it is current. */
  decodeAheadRun: number;
}

interface WindowSlotSample {
  /** Names the sound among the chart's: its path, or the slot's own key once the slot's effects changed it. */
  readonly id: string;
  readonly buffer: AudioBuffer;
}

interface WindowSynthesis {
  /** `LoadBMDSynthSamplesOptions.bpmScale`: the play tempo when the pitch is kept, else 1. */
  readonly bpmScale: number;
  samples: Promise<BMDSynthSamples | undefined>;
  /** Set once there are sounds: not for a chart without any, or while the SoundFont fails to load. */
  ready: boolean;
  /** A window that plays waits for the sounds: they are made even when the tempo changes meanwhile. */
  awaited: boolean;
}

/** What a window of the chart sounds ({@link ChartPreviewEngine.playWindow}). */
interface WindowPlan {
  readonly triggers: readonly TimedSampleTrigger[];
  /** Started before the window, and maybe still sounding at its start. */
  readonly carried: readonly TimedSampleTrigger[];
  readonly synthesized: BMDSynthSamples | undefined;
  /** The decoded sounds, by slot. */
  readonly sources: ReadonlyMap<string, WindowSlotSample>;
  /** What of each to stretch to keep the pitch. */
  readonly requests: readonly {
    readonly key: string;
    readonly path: string;
    readonly source: AudioBuffer;
    readonly segment?: WindowStretchSegment;
  }[];
}

/** Starts the voices of one preview ({@link ChartPreviewEngine}'s `createVoices`). */
interface PreviewVoices {
  /** Starts `trigger`'s `sample` at `when`, partway as it is at chart second `fromSeconds` when that is given. */
  start(trigger: TimedSampleTrigger, sample: PreviewSample, when: number, fromSeconds?: number): void;
  readonly started: number;
}

/**
 * Returns the chart-relative path to the preview audio that should play on song-select focus, or `undefined` when the
 * chart didn't declare one.
 *
 * Resolution priority:
 *
 * 1. `#PREVIEW <path>` (BMS) — stored in `chart.bms.preview` by the parser.
 * 2. `info.preview_music` (bmson) — stored in `chart.bmson.info.previewMusic`.
 *
 * Both are chart-relative paths handed to `resolveChartAudioAsset` unchanged; the audio loader walks the codec-fallback
 * chain (`.opus` / `.ogg` / `.mp3` / `.wav`) and case-insensitive lookup so a chart that says `preview.wav` still
 * resolves to a shipped `preview.ogg`.
 */
export function resolveChartPreviewPath(chart: BeMusicJSON): string | undefined {
  const bms = chart.bms?.preview;
  if (typeof bms === 'string' && bms.length > 0) return bms;
  const bmson = chart.bmson?.info?.previewMusic;
  if (typeof bmson === 'string' && bmson.length > 0) return bmson;
  return undefined;
}

/**
 * Drives the song-select preview audio: a single AudioContext client that schedules playback shortly after the user's
 * cursor settles on a song, and tears it back down when the cursor moves on or the scene goes away.
 *
 * Two playback modes (mirrors the user-facing requirement):
 *
 * 1. **`#PREVIEW` present** — the chart shipped a preview audio file. We resolve it through {@link
 *    resolveChartAudioAsset} (case-insensitive + codec fallback), decode once, and play it on a looped `BufferSource`.
 *
 * 2. **`#PREVIEW` absent, or no file of it plays** — fall back to playing the chart "in place": collect every AUTO
 *    PLAY-audible `TimedSampleTrigger` whose `seconds` fall inside the fallback duration window, decode just those WAVs
 *    (a small subset of the chart's full `#WAVxx` table), and schedule each as a one-shot at `audioContext.currentTime +
 *    trigger.seconds`. Each sounds as a play sounds it (`chart/preview-voices.ts`).
 *
 * Both read the chart as the song list shows it (`resolveListedChart`), so what the `#DEFAULT` branches of a
 * `#CONDITIONAL` block sound is in the preview, as it is in a play that starts.
 *
 * Lifecycle:
 *
 * - `focus(target)` cancels any pending / active playback, then schedules the next start on a `setTimeout` so a fast
 *   scroll past dozens of bars doesn't actually start anything.
 * - `focus(undefined)` is the explicit "stop and forget".
 * - `dispose()` is permanent; further `focus()` calls no-op.
 *
 * Race-safety is handled via a monotonic `activeSequence`: every `focus()` increments it, and every async callback
 * re-checks before mutating state. A WAV decode that returns AFTER the user moved cursor never schedules its source.
 */
export class ChartPreviewEngine {
  private readonly audioContext: AudioContext;
  private readonly output: AudioNode;
  private readonly focusDelayMs: number;
  private readonly fallbackDurationSeconds: number;
  private readonly loopPreviewFile: boolean;
  private readonly onPlaybackStart: ((target: ChartPreviewTarget) => void) | undefined;
  private readonly onPlaybackStop: (() => void) | undefined;
  private currentTarget: ChartPreviewTarget | undefined;
  /**
   * What the focus preview sounds while it may still sound (`chart/preview-continue.ts`): its `#PREVIEW` file, set as
   * the focus arms it, or the fallback's sounds, set as the fallback starts. Focusing another chart that sounds the same
   * keeps it playing.
   */
  private previewKey: string | undefined;
  /** The `#PREVIEW` file that last turned out missing or unplayable: a chart naming it previews as one without. */
  private unplayablePreviewKey: string | undefined;
  /** The source playing a `#PREVIEW` file, once it started: what moves to another chart's level. */
  private previewFileHandle: PreviewSourceHandle | undefined;
  /**
   * Increments on every `focus` (including `focus(undefined)` and `stop`). Async work captures the value at the moment
   * it was scheduled and bails if the field has moved on by the time it can act — that's how we keep stale decodes from
   * silently scheduling sources after the user has moved on.
   */
  private activeSequence = 0;
  private pendingFocusTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * Live preview sources, including short fade-out tails from the previous focus. Tracked so a subsequent `stop()` can
   * disconnect them all in one pass — necessary because the in-place fallback typically schedules many sources at once
   * and the loopable preview-file branch keeps a single source alive across the entire focus.
   */
  private activeSources = new Set<PreviewSourceHandle>();
  /**
   * `true` once the engine has emitted `onPlaybackStart` for the current sequence and not yet emitted the matching
   * `onPlaybackStop`. Keeps the start / stop callbacks paired even when the in-place fallback's first audible sample is
   * delayed by a slow decode.
   */
  private playbackActive = false;
  private disposed = false;
  /** A window preview ({@link playWindow}) was started since the last focus, so even no focus has something to stop. */
  private windowStarted = false;
  private readonly sampleCache: ChartSampleCache | undefined;
  /** The chart a window preview last sounded, with its triggers and decodes, kept for the next window of it. */
  private windowCache: WindowCache | undefined;

  public constructor(audioContext: AudioContext, output: AudioNode, options: ChartPreviewEngineOptions = {}) {
    this.audioContext = audioContext;
    this.output = output;
    this.focusDelayMs = Math.max(0, options.focusDelayMs ?? LR2_PREVIEW_FOCUS_DELAY_MS);
    this.fallbackDurationSeconds = Math.max(
      0,
      options.fallbackDurationSeconds ?? DEFAULT_CHART_PREVIEW_FALLBACK_DURATION_SECONDS,
    );
    this.loopPreviewFile = options.loopPreviewFile ?? true;
    this.onPlaybackStart = options.onPlaybackStart;
    this.onPlaybackStop = options.onPlaybackStop;
    this.sampleCache = options.sampleCache;
  }

  /**
   * Sets the focused song (or clears it). The actual audio playback won't start until the focus-settle delay elapses; a
   * fast scroll past the song therefore doesn't trigger any decode work. Pass `undefined` to stop without re-arming.
   *
   * Idempotent: focusing the same target twice in a row only arms one timer.
   */
  public focus(focused: ChartPreviewTarget | undefined): void {
    if (this.disposed) return;
    if (sameTarget(this.currentTarget, focused) && !this.windowStarted) {
      return;
    }
    const target = focused === undefined ? undefined : listedTarget(focused);
    // Another chart that sounds the same preview (the charts of a track mostly do): it plays on, a file at the new level.
    // A target the host has not parsed yet has no chart to read.
    const focusedChart = target?.chart.chart as BeMusicJSON | undefined;
    const previewPath = focusedChart === undefined ? undefined : resolveChartPreviewPath(focusedChart);
    const fileKey = focusedChart === undefined ? undefined : previewFileKey(target!.chart, previewPath);
    const playsFile = fileKey !== undefined && fileKey !== this.unplayablePreviewKey;
    if (
      target !== undefined &&
      this.currentTarget !== undefined &&
      !this.windowStarted &&
      this.previewKey !== undefined
    ) {
      const continues = playsFile
        ? fileKey === this.previewKey
        : (previewPath === undefined || fileKey !== undefined) && this.fallbackKeyOf(target) === this.previewKey;
      if (continues) {
        this.currentTarget = target;
        if (playsFile) this.retunePreviewFile(target);
        return;
      }
    }
    this.previewKey = playsFile ? fileKey : undefined;
    this.previewFileHandle = undefined;
    this.windowStarted = false;
    const sequence = ++this.activeSequence;
    this.cancelPending();
    this.stopAllSources({ fade: true });
    this.emitPlaybackStop();
    this.currentTarget = target;
    if (!target) {
      return;
    }
    if (this.focusDelayMs <= 0) {
      void this.startPreview(target, sequence);
      return;
    }
    this.pendingFocusTimer = setTimeout(() => {
      this.pendingFocusTimer = undefined;
      void this.startPreview(target, sequence);
    }, this.focusDelayMs);
  }

  /**
   * Sounds `window` of `target`'s chart at once, as AUTO PLAY would play it there (a PRACTICE bar's audition): every
   * sample that starts inside the window, and every sample started before it that still sounds at its start (a long
   * BGM, a long note's keysound) from where it is there, fading out just past the window's end. Whatever was playing
   * (the focus preview, or the previous window) fades out first, and the focus is forgotten, so focusing the chart
   * again re-arms its preview. The chart's triggers and decoded samples are kept for the next window of the same chart.
   */
  public playWindow(target: ChartPreviewTarget, window: ChartPreviewWindow): void {
    if (this.disposed) return;
    const sequence = ++this.activeSequence;
    this.cancelPending();
    this.stopAllSources({ fade: true });
    this.emitPlaybackStop();
    this.currentTarget = undefined;
    this.forgetPreviewFile();
    this.windowStarted = true;
    void this.playWindowNow(listedTarget(target), window, sequence);
  }

  /**
   * Gets the window previews of `target` ready to sound at `settings`' tempo (the bar picker opening, or its tempo
   * changing). In the background, every sample the chart sounds is decoded, nearest `aroundSeconds` first (taken from
   * the sample cache when a play decoded it, and kept there for the play), and a `.bmd` chart's sounds are synthesized;
   * with the pitch kept at another tempo, what each of `bars` sounds is also stretched, nearest `aroundSeconds` first and
   * a sample at a time. A window that plays always goes ahead of the decoding and the stretching. A new tempo or
   * stretcher starts the stretching over; a tempo that keeps the pitch at 1, or a pitch that follows the tempo, stops
   * it. `undefined` settings (the picker closing) stop everything and keep what was done.
   */
  public prepareWindows(
    target: ChartPreviewTarget,
    settings: Omit<ChartPreviewWindow, 'startSeconds' | 'endSeconds'> | undefined,
    bars?: readonly Pick<ChartPreviewWindow, 'startSeconds' | 'endSeconds'>[],
    aroundSeconds?: number,
  ): void {
    if (this.disposed) return;
    if (settings === undefined) {
      const cached = this.windowCache;
      if (cached !== undefined && sameTarget(cached.target, target)) {
        cached.stretcher.prepare(undefined);
        cached.decodeAheadRun += 1;
        // Sounds that are not there yet are tried again the next time the picker opens.
        if (cached.synthesis?.ready !== true) cached.synthesis = undefined;
      }
      return;
    }
    const cache = this.windowCacheFor(listedTarget(target));
    this.claimSamples(cache);
    this.decodeAhead(cache, aroundSeconds ?? 0);
    const rate = resolveWindowTempo(settings);
    const stretching = rate !== 1 && settings.keepPitch === true;
    void this.synthesizeWindows(cache, stretching ? rate : 1);
    if (!stretching) {
      cache.stretcher.prepare(undefined);
      return;
    }
    cache.stretcher.prepare({ rate, algorithm: settings.stretchAlgorithm ?? 'wsola' }, bars, aroundSeconds);
  }

  /**
   * Force-stops any pending / active preview without changing the focused-target field. Use this when the host wants
   * the preview to go silent (scene hidden, song picked, etc.) but is about to call `focus(...)` again with new state.
   */
  public stop(): void {
    if (this.disposed) return;
    // Bump first so async loads/decodes already in flight cannot schedule new sources while we fade the old ones out.
    this.activeSequence += 1;
    this.forgetPreviewFile();
    this.cancelPending();
    this.stopAllSources({ fade: true });
    this.emitPlaybackStop();
  }

  /**
   * Permanent teardown. Stops everything, drops references, and makes subsequent `focus` / `stop` calls no-ops. Doesn't
   * close the AudioContext — the host owns that.
   */
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    // Bump the sequence just like `stop()` so async loads/decodes already in flight cannot resurrect playback after
    // permanent teardown.
    this.activeSequence += 1;
    this.cancelPending();
    this.stopAllSources({ fade: false });
    this.emitPlaybackStop();
    this.currentTarget = undefined;
    this.windowCache?.stretcher.dispose();
  }

  /** The focus preview stops sounding: focusing a chart that sounds the same starts it again. */
  private forgetPreviewFile(): void {
    this.previewKey = undefined;
    this.previewFileHandle = undefined;
  }

  /**
   * The key of `target`'s fallback preview, for a chart of the folder of the fallback playing: only those can sound the
   * same, and working the key out reads the whole chart, too much for every cursor move.
   */
  private fallbackKeyOf(target: ChartPreviewTarget): string | undefined {
    const playing = this.currentTarget;
    if (playing === undefined || !this.previewKey?.startsWith('fallback')) return undefined;
    if (chartFolderKey(playing.chart) !== chartFolderKey(target.chart)) return undefined;
    const chart = target.chart.chart as BeMusicJSON | undefined;
    if (chart === undefined) return undefined;
    const resolved = resolveChart(chart, { inferBmsLNTypeWhenMissing: false });
    return fallbackPreviewKey(
      target.chart,
      collectResolvedPreviewTriggers(resolved, this.fallbackDurationSeconds),
      resolvePreviewSounds(resolved),
      resolveChartPreviewLevel(chart),
    );
  }

  /** Brings the preview file playing to `target`'s level (its `#VOLWAV`) over a moment, without a restart. */
  private retunePreviewFile(target: ChartPreviewTarget): void {
    const handle = this.previewFileHandle;
    if (handle === undefined || handle.stopping) return;
    const level = resolveChartPreviewLevel(target.chart.chart);
    if (level === handle.level) return;
    handle.level = level;
    try {
      const now = this.audioContext.currentTime;
      handle.gain.gain.cancelScheduledValues(now);
      handle.gain.gain.setTargetAtTime(level, now, PREVIEW_FILE_RETUNE_SECONDS);
    } catch {
      // The context closed: nothing sounds to retune.
    }
  }

  private cancelPending(): void {
    if (this.pendingFocusTimer !== undefined) {
      clearTimeout(this.pendingFocusTimer);
      this.pendingFocusTimer = undefined;
    }
  }

  private stopAllSources(options: { fade: boolean }): void {
    const now = this.audioContext.currentTime;
    for (const handle of Array.from(this.activeSources)) {
      if (options.fade) {
        this.fadeOutSource(handle, now);
      } else {
        this.stopSourceImmediately(handle);
      }
    }
  }

  /**
   * Connects `source` to the output at `level`, through an LRX note's balance (`pan`) and, with `ramps`, a gain of its own
   * for its slice's ramps: `level`'s gain carries the preview's fades.
   */
  private attachSource(
    source: AudioBufferSourceNode,
    level: number,
    shape: { readonly pan?: number; readonly ramps?: (param: AudioParam) => void } = {},
  ): PreviewSourceHandle | undefined {
    const shaping: AudioNode[] = [];
    let gain: GainNode;
    try {
      gain = this.audioContext.createGain();
      gain.gain.value = level;
      gain.connect(this.output);
      const { output, balance } = connectStereoBalance(this.audioContext, gain, shape.pan ?? 0);
      if (balance !== undefined) shaping.push(...balance);
      if (shape.ramps === undefined) source.connect(output);
      else {
        const ramp = this.audioContext.createGain();
        shaping.push(ramp);
        source.connect(ramp);
        ramp.connect(output);
        shape.ramps(ramp.gain);
      }
    } catch {
      disconnectQuietly(source);
      return undefined;
    }
    const handle: PreviewSourceHandle = { source, gain, shaping, level, stopping: false };
    this.activeSources.add(handle);
    return handle;
  }

  private fadeOutSource(handle: PreviewSourceHandle, now: number): void {
    if (handle.stopping) return;
    handle.stopping = true;
    const fadeEnd = now + CHART_PREVIEW_STOP_FADE_OUT_SECONDS;
    try {
      const gain = handle.gain.gain;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(gain.value, now);
      gain.linearRampToValueAtTime(0, fadeEnd);
      handle.source.stop(fadeEnd);
    } catch {
      this.finishSource(handle);
      return;
    }
    setTimeout(
      () => {
        if (handle.stopping) {
          this.finishSource(handle);
        }
      },
      CHART_PREVIEW_STOP_FADE_OUT_SECONDS * 1000 + 50,
    );
  }

  /** Fades `handle` out over the fallback window's last seconds and stops it at the window's end. */
  private fadeOutAtWindowEnd(handle: PreviewSourceHandle, fadeStartAt: number, endAt: number): void {
    try {
      const gain = handle.gain.gain;
      gain.setValueAtTime(handle.level, fadeStartAt);
      gain.linearRampToValueAtTime(0, endAt);
      handle.source.stop(endAt);
    } catch {
      // A context that refuses the automation keeps the source as it was: it ends with its sample.
    }
  }

  private stopSourceImmediately(handle: PreviewSourceHandle): void {
    handle.stopping = true;
    try {
      handle.source.stop();
    } catch {
      // `stop()` throws when the source hasn't started yet (a future-scheduled trigger we never reached) or has already
      // ended. Both are fine — we just want it gone.
    }
    this.finishSource(handle);
  }

  private stopSourceAt(handle: PreviewSourceHandle, stopAt: number): void {
    const scheduledStopAt = Number.isFinite(stopAt) ? Math.max(this.audioContext.currentTime, stopAt) : undefined;
    try {
      if (scheduledStopAt !== undefined) {
        handle.source.stop(scheduledStopAt);
      } else {
        handle.source.stop();
      }
    } catch {
      // Already stopped, never started, or context closed.
    }
    if (scheduledStopAt === undefined || scheduledStopAt <= this.audioContext.currentTime + 1e-6) {
      this.finishSource(handle);
    }
  }

  private finishSource(handle: PreviewSourceHandle): void {
    const wasActive = this.activeSources.delete(handle);
    for (const node of [handle.source, ...handle.shaping, handle.gain]) disconnectQuietly(node);
    if (wasActive && this.activeSources.size === 0) {
      // The preview played out (a fallback ends; a file that does not loop): a chart sounding the same starts it again.
      if (this.playbackActive) this.forgetPreviewFile();
      this.emitPlaybackStop();
    }
  }

  private emitPlaybackStart(target: ChartPreviewTarget): void {
    if (this.playbackActive) return;
    this.playbackActive = true;
    this.onPlaybackStart?.(target);
  }

  private emitPlaybackStop(): void {
    if (!this.playbackActive) return;
    this.playbackActive = false;
    this.onPlaybackStop?.();
  }

  private isStale(sequence: number): boolean {
    return this.disposed || sequence !== this.activeSequence;
  }

  private async startPreview(target: ChartPreviewTarget, sequence: number): Promise<void> {
    if (this.isStale(sequence)) return;
    const previewPath = resolveChartPreviewPath(target.chart.chart);
    if (previewPath !== undefined && (await this.playPreviewFile(target, previewPath, sequence))) return;
    if (this.isStale(sequence)) return;
    // The chart focused now, which may be another of the track that names the same file.
    await this.playInPlace(this.currentTarget ?? target, sequence);
  }

  /**
   * Decodes `path` from the first of its files that plays, with the file's own sample rate when `sounds` needs it.
   * `undefined` when none does, or once `isCancelled`.
   */
  private async decodeSample(
    target: ChartPreviewTarget,
    path: string,
    sounds: PreviewSounds | undefined,
    isCancelled: () => boolean,
  ): Promise<CachedChartSample | undefined> {
    const attempted = new Set<BrowserAssetEntry>();
    while (!isCancelled()) {
      const entry = resolveChartAudioAsset(target.source, target.chart.chartPath, path, {
        pathPrefix: target.chart.chart.bms.pathWAV,
        ...(attempted.size ? { excludedEntries: attempted } : {}),
      });
      if (entry === undefined || attempted.has(entry)) return undefined;
      attempted.add(entry);
      try {
        const bytes = await loadAssetBytes(entry);
        if (isCancelled()) return undefined;
        if (!bytes) continue;
        const buffer = await decodeAudioBytes(this.audioContext, bytes);
        // An unreadable header only loses the rate an `#EXWAV` frequency is relative to, as in a play.
        const nativeSampleRate = sounds?.nativeRatePaths.has(path)
          ? await readNativeAudioSampleRate(bytes).catch(() => undefined)
          : undefined;
        if (isCancelled()) return undefined;
        return nativeSampleRate === undefined ? { buffer } : { buffer, nativeSampleRate };
      } catch {
        // A missing or unsupported candidate may still have a playable alternate codec.
      }
    }
    return undefined;
  }

  /** What the slot `key` plays of its file's decode `decoded`: itself, or a buffer with the slot's effects. */
  private slotBuffer(key: string, decoded: CachedChartSample, sounds: PreviewSounds): AudioBuffer {
    const modifiers = sounds.modifiers.get(key);
    return modifiers === undefined
      ? decoded.buffer
      : prepareWAVPlaybackBuffer(this.audioContext, decoded.buffer, modifiers, decoded.nativeSampleRate);
  }

  /** Plays the preview file, or returns `false` when none of its files plays. */
  private async playPreviewFile(target: ChartPreviewTarget, previewPath: string, sequence: number): Promise<boolean> {
    const isStale = (): boolean => this.isStale(sequence);
    const fileKey = previewFileKey(target.chart, previewPath);
    const buffer = (await this.decodeSample(target, previewPath, undefined, isStale))?.buffer;
    if (!buffer) {
      if (!isStale()) {
        this.forgetPreviewFile();
        this.unplayablePreviewKey = fileKey;
      }
      return false;
    }
    if (this.unplayablePreviewKey === fileKey) this.unplayablePreviewKey = undefined;
    this.previewKey = fileKey;
    // LR2 / packages/player-engine both trim leading silence from the preview rendering so the user hears the first audible
    // sample the moment the focus delay elapses, not several hundred milliseconds of "did anything happen?" silence
    // baked into the source file. Web Audio's `start(when, offset)` is exactly the right tool: skip past the silent
    // prefix on first play, and pin the loop boundary to the same offset so every subsequent loop iteration also starts
    // at the first audible sample.
    const audibleOffsetSeconds = findFirstAudibleOffsetSeconds(buffer);
    let source: AudioBufferSourceNode;
    try {
      source = this.audioContext.createBufferSource();
      source.buffer = buffer;
      source.loop = this.loopPreviewFile;
      if (this.loopPreviewFile && audibleOffsetSeconds > 0) {
        source.loopStart = audibleOffsetSeconds;
        // `loopEnd = 0` means "end of buffer", which is what we want.
      }
    } catch {
      return true;
    }
    // The chart focused now, which may be another of the track than the one that armed the preview.
    const handle = this.attachSource(source, resolveChartPreviewLevel((this.currentTarget ?? target).chart.chart));
    if (!handle) return true;
    source.onended = (): void => {
      this.finishSource(handle);
    };
    try {
      source.start(0, audibleOffsetSeconds);
    } catch {
      this.finishSource(handle);
      this.forgetPreviewFile();
      return true;
    }
    this.previewFileHandle = handle;
    this.emitPlaybackStart(target);
    return true;
  }

  private windowCacheFor(target: ChartPreviewTarget): WindowCache {
    const cached = this.windowCache;
    if (cached !== undefined && sameTarget(cached.target, target) && cached.target.chart.chart === target.chart.chart)
      return cached;
    cached?.stretcher.dispose();
    if (cached !== undefined) cached.decodeAheadRun += 1;
    const chart = target.chart.chart;
    const resolved = resolveChart(chart, { inferBmsLNTypeWhenMissing: false });
    const files = new Map<string, BrowserAssetEntry>();
    if (this.sampleCache !== undefined) {
      // As a play of the chart claims the cache (`loadPlaySamples`): the first file of every path some event names.
      const pathPrefix = typeof chart.bms.pathWAV === 'string' ? chart.bms.pathWAV : undefined;
      for (const path of Object.values(resolveReferencedBmsWAVResources(chart))) {
        if (typeof path !== 'string' || files.has(path)) continue;
        const entry = resolveChartAudioAsset(target.source, target.chart.chartPath, path, { pathPrefix });
        if (entry !== undefined) files.set(path, entry);
      }
    }
    const fresh: WindowCache = {
      target,
      resolved,
      triggers: collectResolvedPreviewTriggers(resolved, Number.MAX_VALUE),
      sounds: resolvePreviewSounds(resolved),
      decodes: new Map(),
      slots: new Map(),
      synthesis: undefined,
      stretcher: new PreviewStretchStore(this.audioContext, async (bar, spec) => [
        ...(await this.planWindow(fresh, bar, spec.rate, true)).requests,
      ]),
      files,
      lease: undefined,
      decodeAheadRun: 0,
    };
    this.windowCache = fresh;
    this.claimSamples(fresh);
    return fresh;
  }

  /**
   * Holds the sample cache for `cache`'s chart, as a play of it would: what it keeps of the chart's files stays and
   * serves the window previews, and what they decode is kept for the play.
   */
  private claimSamples(cache: WindowCache): void {
    if (this.sampleCache === undefined) return;
    cache.lease = this.sampleCache.claim(
      {
        source: cache.target.source,
        chartPath: cache.target.chart.chartPath,
        sampleRate: this.audioContext.sampleRate,
      },
      cache.files.values(),
    );
  }

  /** Decodes every sample `cache`'s chart sounds, nearest `aroundSeconds` first, until the next run or stop. */
  private decodeAhead(cache: WindowCache, aroundSeconds: number): void {
    const run = ++cache.decodeAheadRun;
    const paths = orderPreviewDecodePaths(cache.triggers, cache.sounds.wavResources, aroundSeconds);
    void runWithConcurrency(paths, PREVIEW_DECODE_AHEAD_CONCURRENCY, async (path) => {
      if (this.disposed || this.windowCache !== cache || cache.decodeAheadRun !== run) return;
      await this.decodeWindowSample(cache, path);
    });
  }

  /**
   * Decodes a sample once per chart for the window previews; a failed decode is kept as `undefined`. A decode the
   * sample cache holds is taken from it, and a new one is kept in it.
   */
  private decodeWindowSample(cache: WindowCache, path: string): Promise<CachedChartSample | undefined> {
    let decoded = cache.decodes.get(path);
    if (decoded === undefined) {
      // The decode outlives the window that asked for it: the next window of the chart reuses it.
      decoded = this.decodeSharedWindowSample(cache, path);
      cache.decodes.set(path, decoded);
    }
    return decoded;
  }

  private async decodeSharedWindowSample(cache: WindowCache, path: string): Promise<CachedChartSample | undefined> {
    const file = cache.files.get(path);
    const kept = file === undefined ? undefined : cache.lease?.get(file);
    // As a play does: a decode kept without the file's own rate is made again when a slot needs it.
    if (kept !== undefined && (!cache.sounds.nativeRatePaths.has(path) || kept.nativeSampleRate !== undefined))
      return kept;
    const decoded = await this.decodeSample(cache.target, path, cache.sounds, () => this.disposed);
    if (decoded !== undefined && file !== undefined) cache.lease?.set(file, decoded);
    return decoded;
  }

  /** What the slot `key` plays in the window previews, made once per chart. */
  private windowSlot(cache: WindowCache, key: string): Promise<WindowSlotSample | undefined> {
    let slot = cache.slots.get(key);
    if (slot === undefined) {
      slot = this.makeWindowSlot(cache, key);
      cache.slots.set(key, slot);
    }
    return slot;
  }

  private async makeWindowSlot(cache: WindowCache, key: string): Promise<WindowSlotSample | undefined> {
    const path = cache.sounds.wavResources[key];
    if (typeof path !== 'string') return undefined;
    const decoded = await this.decodeWindowSample(cache, path);
    if (decoded === undefined) return undefined;
    const buffer = this.slotBuffer(key, decoded, cache.sounds);
    return { id: buffer === decoded.buffer ? path : decodedSampleKey(path, key), buffer };
  }

  /**
   * A `.bmd` chart's synthesized sounds for its windows at `bpmScale`, as a play renders them: at the play tempo when the
   * pitch is kept. Another tempo drops the last one's.
   */
  private synthesizeWindows(
    cache: WindowCache,
    bpmScale: number,
    awaited = false,
  ): Promise<BMDSynthSamples | undefined> {
    let synthesis = cache.synthesis;
    if (synthesis?.bpmScale !== bpmScale) {
      const fresh: WindowSynthesis = { bpmScale, samples: Promise.resolve(undefined), ready: false, awaited };
      cache.synthesis = synthesis = fresh;
      fresh.samples = loadBMDSynthSamples({
        audioContext: this.audioContext,
        resolved: cache.resolved,
        source: cache.target.source,
        chartPath: cache.target.chart.chartPath,
        bpmScale,
        isCancelled: () => this.disposed || this.windowCache !== cache || (cache.synthesis !== fresh && !fresh.awaited),
      }).then(
        (samples) => {
          fresh.ready = samples !== undefined;
          return samples;
        },
        () => undefined,
      );
    }
    if (awaited) synthesis.awaited = true;
    return synthesis.samples;
  }

  /**
   * What a window of the chart sounds: the triggers in it, those carried into it, their sounds, and with the pitch kept
   * at another tempo (`stretching` to `rate`), what of each to stretch (a sample that has finished before the window
   * sounds nothing in it and is left out; of a long one, only the part the window sounds). `awaited` when the window
   * plays now, not in the background. The chart's `#MIDIFILE` is left out: its bar would wait for the whole song.
   */
  private async planWindow(
    cache: WindowCache,
    window: Pick<ChartPreviewWindow, 'startSeconds' | 'endSeconds'>,
    rate: number,
    stretching: boolean,
    awaited = false,
  ): Promise<WindowPlan> {
    const chart = cache.target.chart.chart;
    const synthesized = await this.synthesizeWindows(cache, stretching ? rate : 1, awaited);
    const triggers = selectChartWindowTriggers(cache.triggers, window);
    // What started before the window and may still sound at its start, as a play that seeks there starts it partway.
    const carried = selectChartWindowCarryOvers(
      cache.triggers,
      window,
      (sampleKey) => usesMonophonicWAVPlayback(chart, sampleKey),
      (trigger) => previewVoiceKey(trigger, synthesized),
    );
    const sources = new Map<string, WindowSlotSample>();
    const byKey = new Map<string, TimedSampleTrigger[]>();
    for (const trigger of [...carried, ...triggers]) {
      if (synthesized?.byEvent.has(trigger.event)) continue;
      const list = byKey.get(trigger.sampleKey);
      if (list === undefined) byKey.set(trigger.sampleKey, [trigger]);
      else list.push(trigger);
    }
    await Promise.all(
      [...byKey.keys()].map(async (key) => {
        const slot = await this.windowSlot(cache, key);
        if (slot !== undefined) sources.set(key, slot);
      }),
    );
    if (!stretching) return { triggers, carried, synthesized, sources, requests: [] };
    const requests = [...sources].flatMap(([key, { id, buffer }]) => {
      const needs = windowSampleNeeds(byKey.get(key) ?? [], window, rate, buffer.duration).filter(
        (need) => need.endSeconds > need.startSeconds,
      );
      if (needs.length === 0) return [];
      const segment = resolveWindowStretchSegment(needs, buffer.duration);
      return [{ key, path: id, source: buffer, ...(segment !== undefined ? { segment } : {}) }];
    });
    return { triggers, carried, synthesized, sources, requests };
  }

  private async playWindowNow(target: ChartPreviewTarget, window: ChartPreviewWindow, sequence: number): Promise<void> {
    const chart = target.chart.chart;
    const cache = this.windowCacheFor(target);
    // The play tempo: chart seconds pass `rate` times as fast. A keep-pitch window plays stretched samples at rate 1, a
    // pitch-following one plays the samples `rate` times as fast.
    const rate = resolveWindowTempo(window);
    const stretching = rate !== 1 && window.keepPitch === true;
    const { triggers, carried, synthesized, sources, requests } = await this.planWindow(
      cache,
      window,
      rate,
      stretching,
      true,
    );
    if (triggers.length === 0 && carried.length === 0) return;
    const samples = new Map<string, PreviewSample>();
    if (!stretching) for (const [key, { buffer }] of sources) samples.set(key, { buffer });
    else {
      const spec = { rate, algorithm: window.stretchAlgorithm ?? 'wsola' } as const;
      // The bar goes ahead of the background, which then carries on nearest this bar.
      cache.stretcher.prepare(spec, undefined, window.startSeconds);
      const stretched = await cache.stretcher.stretch(spec, requests);
      requests.forEach(({ key, source }, index) => {
        const part = stretched[index];
        samples.set(
          key,
          part === undefined
            ? { buffer: source }
            : { buffer: part.buffer, atTempo: { sourceSeconds: source.duration, segmentStart: part.segmentStart } },
        );
      });
    }
    if (this.isStale(sequence)) return;
    const sampleOf = (trigger: TimedSampleTrigger): PreviewSample | undefined => {
      const buffer = synthesized?.byEvent.get(trigger.event);
      if (buffer === undefined) return samples.get(trigger.sampleKey);
      return stretching ? { buffer, atTempo: { sourceSeconds: buffer.duration * rate, segmentStart: 0 } } : { buffer };
    };
    const startAt = this.audioContext.currentTime + 0.02;
    const span = Math.max(0, window.endSeconds - window.startSeconds) / rate;
    const voices = this.createVoices(chart, cache.sounds, synthesized, {
      tempo: rate,
      ...resolvePreviewFallbackFade(
        startAt,
        span + CHART_PREVIEW_WINDOW_FADE_OUT_SECONDS,
        CHART_PREVIEW_WINDOW_FADE_OUT_SECONDS,
      ),
    });
    for (const trigger of carried) {
      const sample = sampleOf(trigger);
      if (sample !== undefined) voices.start(trigger, sample, startAt, window.startSeconds);
    }
    for (const trigger of triggers) {
      const sample = sampleOf(trigger);
      if (sample !== undefined)
        voices.start(trigger, sample, startAt + Math.max(0, trigger.seconds - window.startSeconds) / rate);
    }
    if (voices.started > 0) this.emitPlaybackStart(target);
  }

  /**
   * The voices of one preview of `chart`, started in the chart's order as a play starts them: a slot (or a synthesized
   * sound's voice) that has one voice cuts the sound before it, and the notes that share one slice of a bmson sample at
   * the same time sound it once. They fade out from `fadeStartAt` and end at `endAt`.
   */
  private createVoices(
    chart: BeMusicJSON,
    sounds: PreviewSounds,
    synthesized: BMDSynthSamples | undefined,
    timing: { readonly tempo: number; readonly fadeStartAt: number; readonly endAt: number },
  ): PreviewVoices {
    const level = resolveChartPreviewLevel(chart);
    const activeByVoice = new Map<string, PreviewSourceHandle>();
    const sliceStarts = new Map<string, number>();
    let started = 0;
    const start: PreviewVoices['start'] = (trigger, sample, when, fromSeconds) => {
      const { sampleSliceId } = trigger;
      if (sampleSliceId !== undefined && sliceStarts.get(sampleSliceId) === when) return;
      const voice = resolvePreviewVoice(trigger, sample, timing.tempo, fromSeconds);
      if (voice === undefined) return;
      const { offsetSeconds, lengthSeconds, envelope, playbackRate } = voice;
      let source: AudioBufferSourceNode;
      try {
        source = this.audioContext.createBufferSource();
        source.buffer = sample.buffer;
        if (playbackRate !== 1) source.playbackRate.value = playbackRate;
      } catch {
        return;
      }
      const handle = this.attachSource(source, level * sounds.gainOf(trigger), {
        pan: trigger.samplePan,
        ...(hasRamps(envelope)
          ? { ramps: (param) => scheduleSliceEnvelope(param, when, lengthSeconds, envelope, playbackRate) }
          : {}),
      });
      if (!handle) return;
      const voiceKey = previewVoiceKey(trigger, synthesized);
      source.onended = (): void => {
        if (activeByVoice.get(voiceKey) === handle) activeByVoice.delete(voiceKey);
        this.finishSource(handle);
      };
      try {
        const previous = activeByVoice.get(voiceKey);
        if (previous !== undefined && usesMonophonicWAVPlayback(chart, trigger.sampleKey))
          this.stopSourceAt(previous, when);
        // A cut slice rings on past its end while it fades out.
        if (lengthSeconds !== undefined) source.start(when, offsetSeconds, lengthSeconds + envelope.fadeOut);
        else source.start(when, offsetSeconds);
        this.fadeOutAtWindowEnd(handle, timing.fadeStartAt, timing.endAt);
        started += 1;
        activeByVoice.set(voiceKey, handle);
        if (sampleSliceId !== undefined) sliceStarts.set(sampleSliceId, when);
      } catch {
        // `start` rejects on negative offsets / out-of-range values that can sneak in for malformed bmson slice
        // metadata. Keep going — one bad trigger shouldn't mute the rest of the preview.
        this.finishSource(handle);
      }
    };
    return {
      start,
      get started() {
        return started;
      },
    };
  }

  private async playInPlace(target: ChartPreviewTarget, sequence: number): Promise<void> {
    const chart = target.chart.chart;
    const resolved = resolveChart(chart, { inferBmsLNTypeWhenMissing: false });
    const triggers = collectResolvedPreviewTriggers(resolved, this.fallbackDurationSeconds);
    const midiPlans = this.fallbackDurationSeconds > 0 ? planMIDIFiles(resolved.source) : [];
    if (triggers.length === 0 && midiPlans.length === 0) return;
    // The chart's `#MIDIFILE`, only as much of it as the preview plays.
    const renderingMIDI = loadMIDIFiles(midiPlans, {
      audioContext: this.audioContext,
      source: target.source,
      chartPath: target.chart.chartPath,
      preview: { maxSeconds: this.fallbackDurationSeconds, isCancelled: () => this.isStale(sequence) },
    }).catch(() => []);
    // A `.bmd` chart's synthesizer sounds, rendered as a play renders them (one per object, for its gate's length).
    const synthesized = loadBMDSynthSamples({
      audioContext: this.audioContext,
      resolved,
      source: target.source,
      chartPath: target.chart.chartPath,
      isCancelled: () => this.isStale(sequence),
    }).catch(() => undefined);
    const sounds = resolvePreviewSounds(resolved);
    // Only the slots the preview sounds, and each of their files once however many slots play it.
    const slotsByPath = new Map<string, Set<string>>();
    for (const { sampleKey } of triggers) {
      const path = sounds.wavResources[sampleKey];
      if (typeof path !== 'string') continue;
      const slots = slotsByPath.get(path);
      if (slots === undefined) slotsByPath.set(path, new Set([sampleKey]));
      else slots.add(sampleKey);
    }
    const buffers = new Map<string, AudioBuffer>();
    await Promise.all(
      [...slotsByPath].map(async ([path, slots]) => {
        const decoded = await this.decodeSample(target, path, sounds, () => this.isStale(sequence));
        if (decoded === undefined) return;
        for (const key of slots) buffers.set(key, this.slotBuffer(key, decoded, sounds));
      }),
    );
    const synthesizedSounds = await synthesized;
    const [midiFile] = await renderingMIDI;
    if (this.isStale(sequence)) return;
    const bufferOf = (trigger: TimedSampleTrigger): AudioBuffer | undefined =>
      synthesizedSounds?.byEvent.get(trigger.event) ?? buffers.get(trigger.sampleKey);
    // Charts often have a few seconds of silent intro (no events until measure 1+). Pinning the first DECODABLE trigger
    // to `t=0` removes that lead-in so the user hears the first hit as soon as the focus delay elapses, matching how
    // `packages/player-engine`'s CLI preview trims its rendered waveform. We pick the earliest trigger whose WAV actually
    // decoded — a missing-buffer trigger contributes no audio, so leaving its `seconds` as the anchor would just
    // re-introduce the silence we're trying to remove.
    // A MIDI file starts with the chart, often on a silent bar of setup: its first sound counts, not its start.
    const leads = midiFile === undefined ? [] : [midiFile.seconds + findFirstAudibleOffsetSeconds(midiFile.buffer)];
    const firstAudible = triggers.find((trigger) => bufferOf(trigger) !== undefined);
    if (firstAudible !== undefined) leads.push(firstAudible.seconds);
    const leadOffsetSeconds = leads.length === 0 ? 0 : Math.min(...leads);
    const startAt = this.audioContext.currentTime;
    const voices = this.createVoices(chart, sounds, synthesizedSounds, {
      tempo: 1,
      ...resolvePreviewFallbackFade(
        startAt,
        this.fallbackDurationSeconds - leadOffsetSeconds,
        CHART_PREVIEW_FALLBACK_FADE_OUT_SECONDS,
      ),
    });
    if (midiFile !== undefined) {
      const { event, seconds, buffer } = midiFile;
      const trigger = {
        event,
        beat: 0,
        seconds,
        channel: event.channel,
        sampleKey: event.value,
        sampleOffsetSeconds: 0,
      };
      voices.start(trigger, { buffer }, startAt, leadOffsetSeconds);
    }
    for (const trigger of triggers) {
      const buffer = bufferOf(trigger);
      if (buffer !== undefined)
        voices.start(trigger, { buffer }, startAt + Math.max(0, trigger.seconds - leadOffsetSeconds));
    }
    if (voices.started > 0) {
      // What it sounds, so a chart of the track that sounds the same lets it play on.
      this.previewKey = fallbackPreviewKey(target.chart, triggers, sounds, resolveChartPreviewLevel(chart));
      this.emitPlaybackStart(target);
    }
  }
}

/** The voice a trigger plays in: its slot, or for a synthesized sound the slot and the gate's length (`bmdVoiceKey`). */
function previewVoiceKey(trigger: TimedSampleTrigger, synthesized: BMDSynthSamples | undefined): string {
  return synthesized?.voiceByEvent.get(trigger.event) ?? trigger.sampleKey;
}

function hasRamps(envelope: SampleSliceEnvelope): boolean {
  return envelope.fadeIn > 0 || envelope.fadeOut > 0;
}

/** The tempo a window plays at; 1 when unset or unusable. */
function resolveWindowTempo({ tempo }: Pick<ChartPreviewWindow, 'tempo'>): number {
  return tempo !== undefined && Number.isFinite(tempo) && tempo > 0 ? tempo : 1;
}

function disconnectQuietly(node: AudioNode): void {
  try {
    node.disconnect();
  } catch {
    // Already disconnected, or never connected: nothing to tear down.
  }
}

/**
 * Pure helper: pulls every AUTO PLAY-audible sample-trigger event out of `chart` whose chart-time falls inside the
 * preview window. Invisible objects update lane keysound state during gameplay, but AUTO PLAY does not directly sound
 * them, so the fallback preview skips them too. Exported for tests so the windowing math has direct coverage;
 * production callers reach this through {@link ChartPreviewEngine}.
 *
 * `cutoffSeconds <= 0` returns an empty array — the engine skips the in-place fallback entirely in that case.
 */
export function collectChartPreviewTriggers(chart: BeMusicJSON, cutoffSeconds: number): TimedSampleTrigger[] {
  if (!Number.isFinite(cutoffSeconds) || cutoffSeconds <= 0) return [];
  return collectResolvedPreviewTriggers(resolveChart(chart, { inferBmsLNTypeWhenMissing: false }), cutoffSeconds);
}

/** {@link collectChartPreviewTriggers} of a chart already resolved: its triggers keep the resolved chart's events. */
function collectResolvedPreviewTriggers(resolved: ResolvedChart, cutoffSeconds: number): TimedSampleTrigger[] {
  if (!Number.isFinite(cutoffSeconds) || cutoffSeconds <= 0) return [];
  // LR2 negative-BPM reversal: the gameplay engine's event pump freezes at the reversal — nothing past it ever
  // sounds, and on the reversal tick only the BGM LR2 orders before the negative BPM does — so the select-scene
  // preview drops the same triggers.
  const { reversal } = resolved;
  return resolved.sampleTriggers
    .filter(
      (trigger) =>
        !isInvisibleNoteChannel(trigger.channel) &&
        trigger.seconds < cutoffSeconds &&
        firesBeforeTempoReversal(reversal, trigger.seconds, trigger.channel),
    )
    .sort((left, right) => left.seconds - right.seconds);
}

/**
 * Pure helper: the triggers of `triggers` (sorted by time, as {@link collectChartPreviewTriggers} returns them) that start
 * inside `window`, `[startSeconds, endSeconds)`. What started before the window is {@link selectChartWindowCarryOvers}'.
 */
export function selectChartWindowTriggers(
  triggers: readonly TimedSampleTrigger[],
  window: ChartPreviewWindow,
): TimedSampleTrigger[] {
  if (!(window.endSeconds > window.startSeconds)) return [];
  const startSeconds = window.startSeconds - 1e-6;
  const endSeconds = window.endSeconds - 1e-6;
  return triggers.filter((trigger) => trigger.seconds >= startSeconds && trigger.seconds < endSeconds);
}

/**
 * Pure helper: the triggers of `triggers` (sorted by time) that start before `window` and may still sound at its start,
 * to be started partway (`resolveChartWindowCarryOver`) as a play that seeks there does. Under monophonic WAV playback
 * (BMS) a voice's later trigger cuts its earlier ones, so only each voice's last trigger before the window counts; a
 * voice is a slot unless `voiceOf` says otherwise. A slice that has ended by the window, as all but the last of a bmson
 * sample cut into notes have, is left out.
 */
export function selectChartWindowCarryOvers(
  triggers: readonly TimedSampleTrigger[],
  window: Pick<ChartPreviewWindow, 'startSeconds'>,
  monophonic: boolean | ((sampleKey: string) => boolean),
  voiceOf: (trigger: TimedSampleTrigger) => string = (trigger) => trigger.sampleKey,
): TimedSampleTrigger[] {
  const startSeconds = window.startSeconds - 1e-6;
  const isMonophonic = typeof monophonic === 'boolean' ? () => monophonic : monophonic;
  const lastByVoice = new Map<string, TimedSampleTrigger>();
  const kept: TimedSampleTrigger[] = [];
  for (const trigger of triggers) {
    if (!(trigger.seconds < startSeconds)) continue;
    if (isMonophonic(trigger.sampleKey)) lastByVoice.set(voiceOf(trigger), trigger);
    else if (resolveChartWindowCarryOver(trigger, Infinity, window.startSeconds) !== undefined) kept.push(trigger);
  }
  return [...kept, ...lastByVoice.values()].sort((left, right) => left.seconds - right.seconds);
}

/** A part of a sample, in its own seconds: `[startSeconds, endSeconds)`. */
export interface WindowStretchSegment {
  readonly startSeconds: number;
  readonly endSeconds: number;
}

/**
 * Pure helper: the parts of one sample a window sounds, in the sample's own seconds, for each of its `triggers` (those
 * in the window and those carried into it): from where it starts sounding (its slice offset, and how far it played
 * before the window for one carried in) up to the window's end and its fade-out, at the play tempo `rate` and an LRX
 * note's own rate, or its slice's end and release.
 */
export function windowSampleNeeds(
  triggers: readonly Pick<
    TimedSampleTrigger,
    'seconds' | 'sampleOffsetSeconds' | 'sampleDurationSeconds' | 'samplePlaybackRate' | 'sampleReleaseSeconds'
  >[],
  window: Pick<ChartPreviewWindow, 'startSeconds' | 'endSeconds'>,
  rate: number,
  sampleDurationSeconds: number,
): WindowStretchSegment[] {
  // The fade-out runs in context time: `rate` chart seconds, and as many of the sample's, per second.
  const tail = CHART_PREVIEW_WINDOW_FADE_OUT_SECONDS * rate;
  return triggers.map((trigger) => {
    const offset = trigger.sampleOffsetSeconds ?? 0;
    const voiceRate = previewVoiceRate(trigger);
    const sliceEnd =
      trigger.sampleDurationSeconds === undefined
        ? sampleDurationSeconds
        : offset + trigger.sampleDurationSeconds + (trigger.sampleReleaseSeconds ?? 0);
    const startSeconds = offset + Math.max(0, window.startSeconds - trigger.seconds) * voiceRate;
    const endSeconds = Math.min(
      sliceEnd,
      offset + (Math.max(0, window.endSeconds - trigger.seconds) + tail) * voiceRate,
    );
    return { startSeconds, endSeconds: Math.max(startSeconds, endSeconds) };
  });
}

/** How long a sample has to be before a window stretches only the part of it it sounds. */
export const WINDOW_STRETCH_SEGMENT_MIN_SAMPLE_SECONDS = 4;

/** How far past what a window sounds a stretched part reaches on either side, so the stretcher settles before it. */
export const WINDOW_STRETCH_SEGMENT_PAD_SECONDS = 0.25;

/**
 * Pure helper: the part of a sample of `sampleDurationSeconds` a window stretches to sound `needs`
 * ({@link windowSampleNeeds}), padded by {@link WINDOW_STRETCH_SEGMENT_PAD_SECONDS} and snapped out to whole tenths so
 * the windows of one bar share it; `undefined` stretches the whole sample, as for a short one or one the window sounds
 * most of.
 */
export function resolveWindowStretchSegment(
  needs: readonly WindowStretchSegment[],
  sampleDurationSeconds: number,
): WindowStretchSegment | undefined {
  if (!(sampleDurationSeconds > WINDOW_STRETCH_SEGMENT_MIN_SAMPLE_SECONDS) || needs.length === 0) return undefined;
  const from = Math.min(...needs.map((need) => need.startSeconds)) - WINDOW_STRETCH_SEGMENT_PAD_SECONDS;
  const to = Math.max(...needs.map((need) => need.endSeconds)) + WINDOW_STRETCH_SEGMENT_PAD_SECONDS;
  const startSeconds = Math.max(0, Math.floor(from * 10) / 10);
  const endSeconds = Math.min(sampleDurationSeconds, Math.ceil(to * 10) / 10);
  if (!(endSeconds > startSeconds) || endSeconds - startSeconds >= sampleDurationSeconds * 0.75) return undefined;
  return { startSeconds, endSeconds };
}

/**
 * Pure helper: the level a preview plays at, so it sounds as loud as the play. A play sums its samples into mixers at
 * {@link MIXER_HEADROOM_GAIN_LINEAR} (about −6 dB) and applies the chart's `#VOLWAV`; the preview takes both, where it
 * used to sum at unity and sound louder than the chart itself.
 */
export function resolveChartPreviewLevel(chart: Pick<BeMusicJSON, 'bms'>): number {
  return MIXER_HEADROOM_GAIN_LINEAR * volWAVToLinearGain(chart.bms.volWAV);
}

/**
 * Pure helper: when the in-place fallback starts fading and when it ends, in context time. The window is
 * `windowSeconds` long from `startAt` (the cutoff less the trimmed lead-in); the fade takes its last `fadeSeconds`, or
 * the whole window when that is shorter.
 */
export function resolvePreviewFallbackFade(
  startAt: number,
  windowSeconds: number,
  fadeSeconds: number,
): { fadeStartAt: number; endAt: number } {
  const span = Number.isFinite(windowSeconds) ? Math.max(0, windowSeconds) : 0;
  const fade = Number.isFinite(fadeSeconds) ? Math.min(Math.max(0, fadeSeconds), span) : 0;
  const endAt = startAt + span;
  return { fadeStartAt: endAt - fade, endAt };
}

/** How quickly the preview file kept playing moves to another chart's level: the time constant, in seconds. */
const PREVIEW_FILE_RETUNE_SECONDS = 0.05;

/**
 * `target` with its chart as the song list shows it, or `target` itself when that is the chart it has. The listed chart is
 * one object per library chart, so the window previews still find their chart by identity.
 */
function listedTarget(target: ChartPreviewTarget): ChartPreviewTarget {
  // A target the host has not parsed yet has no chart to read.
  const chart = target.chart.chart as BeMusicJSON | undefined;
  if (chart === undefined) return target;
  const listed = resolveListedChart(chart);
  return listed === chart ? target : { ...target, chart: { ...target.chart, chart: listed } };
}

function sameTarget(a: ChartPreviewTarget | undefined, b: ChartPreviewTarget | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.chart.id === b.chart.id && a.source.id === b.source.id;
}

/**
 * Minimal contract for the parts of `AudioBuffer` the leading- silence scan reads. Defined separately so unit tests can
 * feed in a duck-typed object without summoning a real Web Audio AudioBuffer (which doesn't exist in node test envs),
 * and so the helper isn't gratuitously coupled to the DOM type's `Float32Array<ArrayBuffer>` parameterization.
 */
export interface AudibleOffsetBuffer {
  numberOfChannels: number;
  sampleRate: number;
  length: number;
  getChannelData(channel: number): Float32Array;
}

/**
 * Returns the time of the first audible sample in `buffer`, or `0` if the whole buffer is below {@link
 * PREVIEW_SILENCE_THRESHOLD} (in which case there's nothing to skip — sit at the start).
 *
 * Walks every channel in lock-step so a stereo file with silence on the left channel but tone on the right doesn't get
 * incorrectly trimmed. Threshold matches `trimPreviewLeadingSilence` in `packages/player-engine`'s CLI preview module — the
 * two implementations should produce identical "first audible point" answers for the same source file so the web and
 * CLI players stay in lockstep.
 *
 * Linear scan with a fast inner loop; even a 5-second 44.1 kHz stereo buffer (~440 k samples) finishes in well under 1
 * ms, dwarfed by the surrounding `decodeAudioData` cost.
 */
export function findFirstAudibleOffsetSeconds(
  buffer: AudibleOffsetBuffer,
  threshold: number = PREVIEW_SILENCE_THRESHOLD,
): number {
  const channelCount = buffer.numberOfChannels;
  if (channelCount === 0) return 0;
  const length = buffer.length;
  if (length === 0) return 0;
  // Cache `getChannelData` calls — repeated calls allocate a fresh `Float32Array` view in some implementations and
  // would dominate the inner loop's runtime.
  const channels: Float32Array[] = [];
  for (let channel = 0; channel < channelCount; channel += 1) {
    channels.push(buffer.getChannelData(channel));
  }
  for (let frame = 0; frame < length; frame += 1) {
    for (let channel = 0; channel < channelCount; channel += 1) {
      if (Math.abs(channels[channel]![frame]!) > threshold) {
        return frame / buffer.sampleRate;
      }
    }
  }
  return 0;
}
