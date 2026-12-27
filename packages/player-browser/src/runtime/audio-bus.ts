import {
  createLowLatencyCompressorNode,
  disposeLowLatencyCompressorNode,
  isLowLatencyCompressorLoaded,
  loadLowLatencyCompressor,
  setLowLatencyCompressorParams,
} from './low-latency-compressor.ts';
import { masterOutput } from './master-volume.ts';
/**
 * Audio routing for the gameplay scene.
 *
 * Three modes are supported:
 *
 * - **`'split'`** (default) — separate compressors on the key-sound and BGM buses, plus a master compressor that
 *   catches the summed peaks. Each compressed mode trims the signal before compression, then restores most of that
 *   level after the compressor stack, so hot source files do not drive the compressors as hard. Each bus is tuned for
 *   its content: key bus is transient-aware (jacks / dense input bursts), BGM bus is gentler / more musical, master is
 *   a final clip-protection limiter. This pattern matches the standard mastering bus layout and prevents the BGM from
 *   ducking under dense input bursts (the classic single-bus failure mode).
 *
 * - **`'legacy'`** — the original single-compressor bus, kept for A/B comparison via the player's `?compressor=legacy`
 *   URL flag. Sample sources still connect to the same `keyMixer` / `bgmMixer` nodes so the gameplay code stays
 *   mode-agnostic; the builder just collapses both into a single compressor stage.
 *
 * - **`'off'`** — bypass every compressor, compressed-mode input trim, and makeup gain. The two bus mixers still pass
 *   through the chart-level `#VOLWAV` gain and output tap. Used by the player checkbox to compare against an unprocessed
 *   signal path.
 *
 * The graph topology stays stable across mode switches: the `keyMixer` / `bgmMixer` `GainNode`s are always the
 * connection point for sample sources, so flipping the mode is a `disconnect()` + reconnect of the downstream wiring
 * rather than a full rebuild. That matters because hundreds of one-shot `BufferSourceNode`s come and go per second on
 * dense charts; rebuilding their connection point would be a real performance hazard.
 *
 * Each compressor runs on one of two engines ({@link CompressorEngine}): the browser's `DynamicsCompressorNode`, which
 * delays its output by a fixed 6 ms look-ahead (12 ms through the split bus's two stages), or the low-latency audio
 * worklet, which has no look-ahead and soft-clips the last stage instead. Both take the same parameters.
 *
 * Compressor parameter values are exported as plain readonly objects so they're easy to unit-test (no `AudioContext`
 * required) and easy to tweak in one place. See `audio-bus.test.ts` for sanity-range coverage.
 */

export type CompressorMode = 'split' | 'legacy' | 'off';

/**
 * What runs the compressors:
 *
 * - `'low-latency'` (default) — an audio worklet with no look-ahead (`compressor-kernel.ts`). Sound leaves each stage on
 *   the sample it arrives; the last stage (`master`, or `legacy`) soft-clips under full scale to catch what its attack
 *   lets through. A context without audio worklets falls back to `'native'`.
 * - `'native'` — the browser's `DynamicsCompressorNode`, which delays its output by 6 ms (Chromium, Firefox and WebKit
 *   alike) to see peaks coming: 12 ms through the split bus, 6 ms through the legacy one.
 */
export type CompressorEngine = 'low-latency' | 'native';

/**
 * `DynamicsCompressorNode` parameter set (in spec units — same names as the Web Audio properties). Exported so the player
 * / debug tooling can introspect the active values without reading them off a live `AudioContext`.
 */
export interface CompressorParams {
  /** Threshold in dB. Compression starts above this input level. */
  threshold: number;
  /**
   * Compression ratio (`x:1`). 1 = no compression, ∞ = limiter. We stick to `1..20` per the Web Audio spec's clamp.
   */
  ratio: number;
  /** Attack time in seconds. Web Audio range: 0..1. */
  attack: number;
  /** Release time in seconds. Web Audio range: 0..1. */
  release: number;
  /**
   * Knee width in dB. Larger values = softer onset. Web Audio range: 0..40.
   */
  knee: number;
}

/**
 * Key-sound bus compressor. Tuned for punch: each hit's attack transient passes before the gain comes down, so
 * keysounds keep their snap, while dense jacks and 16th-note bursts still get their summed body caught.
 *
 * Rationale per parameter: - `threshold = -6`: high enough that hot-but-normal hits are not constantly compressed after
 * the compressor input trim, while dense same-lane bursts still cross it. - `ratio = 3`: controls bursts gently, so a
 * hit's body is evened out rather than flattened. - `attack = 0.012`: slow enough that the first ~10 ms of each hit —
 * the click / snap that reads as attack — passes uncompressed (the master limiter still guards the absolute peak). -
 * `release = 0.08`: recovers before the next 16th at typical tempos, so one hit's gain reduction doesn't dull the next
 * hit's transient. - `knee = 3`: a firmer knee keeps the onset defined instead of easing compression in early.
 */
export const KEY_BUS_COMPRESSOR_PARAMS: Readonly<CompressorParams> = {
  threshold: -6,
  ratio: 3,
  attack: 0.012,
  release: 0.08,
  knee: 3,
};

/**
 * BGM bus compressor. Tuned as gentle glue: it evens out the auto-triggered background bed so it sits under the
 * keysounds, without the per-hit pumping of the key bus compressor.
 *
 * Rationale per parameter: - `threshold = -10`: works on the bed's body a little more consistently than before, so its
 * level stays steady under the keysounds, while already-mastered samples see only light reduction after the input trim.
 * - `ratio = 2`: glue, not squash. - `attack = 0.025`: slow enough that drum-loop kicks and snares in the BGM keep their
 * own attack. - `release = 0.25`: long enough to avoid pumping on the beat grid. - `knee = 12`: soft, so the compressor
 * doesn't introduce a detectable threshold artefact.
 */
export const BGM_BUS_COMPRESSOR_PARAMS: Readonly<CompressorParams> = {
  threshold: -10,
  ratio: 2,
  attack: 0.025,
  release: 0.25,
  knee: 12,
};

/**
 * Master bus compressor. Final clip-protection limiter. With the key / BGM compressors already shaping their respective
 * buses, the master only needs to catch the summed peaks, so it's tuned as a ceiling that stays out of the way until a
 * peak actually threatens to clip.
 *
 * Rationale per parameter: - `threshold = -1.5`: leaves explicit headroom below 0 dBFS while touching less of the
 * keysound transients the key bus now lets through. - `ratio = 20`: the Web Audio maximum — a firm ceiling, so the
 * limiter does its work in a few dB of peaks instead of compressing the mix. - `attack = 0.002`: still catches peaks
 * within a couple of milliseconds, but no longer shaves the very front of every hit. - `release = 0.15`: slower than
 * the key bus so the limiter doesn't pump or distort on sustained bass. - `knee = 1`: hard knee so it activates
 * decisively at the threshold.
 */
export const MASTER_BUS_COMPRESSOR_PARAMS: Readonly<CompressorParams> = {
  threshold: -1.5,
  ratio: 20,
  attack: 0.002,
  release: 0.15,
  knee: 1,
};

/**
 * Legacy (pre-split) single-compressor params. Preserved verbatim from the original `prepareAudio` block so the
 * `'legacy'` mode is a true byte-for-byte revert that the player can flip to via the `?compressor=legacy` URL flag.
 */
export const LEGACY_COMPRESSOR_PARAMS: Readonly<CompressorParams> = {
  threshold: -8,
  ratio: 4,
  attack: 0.003,
  release: 0.12,
  knee: 6,
};

/**
 * Compressor input trim (linear, not dB) applied only in compressed modes (`'split'` / `'legacy'`). This gives hot
 * source files extra headroom before they hit the compressor thresholds, so normal playback stays more transparent and
 * the compressors spend most of their work on real overloads.
 */
export const COMPRESSOR_INPUT_TRIM_GAIN_LINEAR: number = 10 ** (-3 / 20);

/**
 * Makeup gain (linear, not dB) applied after the compressor stack. It broadly offsets
 * `COMPRESSOR_INPUT_TRIM_GAIN_LINEAR`, but remains inside the master limiter path so peaks are still caught before the
 * chart-level `#VOLWAV` gain and output tap.
 */
export const MASTER_MAKEUP_GAIN_LINEAR: number = 10 ** (3 / 20);

/**
 * Per-mixer summing-headroom gain (linear). Each `BufferSourceNode` connects to `keyMixer` / `bgmMixer` at unity, so N
 * simultaneous samples sum to amplitude N at the mixer output. With BMS charts routinely overlapping 4–6 samples (chord
 * notes + scratch + BGM layers), the un-attenuated sum digital-clips at the destination (16-bit DAC clamp). Setting the
 * mixer gain below unity buys `1/MIXER_HEADROOM_GAIN_LINEAR` clean voices before the compressor stack has to do
 * anything; remaining peaks are caught by the master limiter.
 *
 * `0.5` ≈ −6 dB → ~2 simultaneous unity-amplitude samples sum to full scale. Combined with compressed-mode input trim
 * and the split-bus master limiter (threshold = −2 dB, ratio 10), the perceived headroom is generous enough that
 * sustained clipping is essentially impossible on typical BMS charts. Single-source playback is quieter than with unity
 * mixers, but compressed modes restore a measured amount after the compressor stack; this is preferable to having the
 * player surreptitiously clip.
 */
export const MIXER_HEADROOM_GAIN_LINEAR = 0.5;

/**
 * Per-compressor-stage identifier used by {@link AudioBusHandle.setStageEnabled}.
 *
 * - `'key'` — key bus compressor (between `keyMixer` and master).
 * - `'bgm'` — BGM bus compressor (between `bgmMixer` and master).
 * - `'master'` — final master bus compressor.
 *
 * Stage toggles only have an effect in `'split'` mode. `'legacy'` has just a single compressor (toggling individual
 * stages there is meaningless — use mode `'off'` to bypass it) and `'off'` is already a complete bypass.
 */
export type CompressorStage = 'key' | 'bgm' | 'master';

/** Compressor whose parameters can be tuned: the three split-mode stages, or the single `'legacy'` compressor. */
export type TunableCompressor = CompressorStage | 'legacy';

/** Factory parameters of every tunable compressor. */
export const DEFAULT_COMPRESSOR_PARAMS: Readonly<Record<TunableCompressor, Readonly<CompressorParams>>> = {
  key: KEY_BUS_COMPRESSOR_PARAMS,
  bgm: BGM_BUS_COMPRESSOR_PARAMS,
  master: MASTER_BUS_COMPRESSOR_PARAMS,
  legacy: LEGACY_COMPRESSOR_PARAMS,
};

/** Web Audio `DynamicsCompressorNode` ranges each parameter is clamped to. */
export const COMPRESSOR_PARAM_RANGES: Readonly<Record<keyof CompressorParams, { min: number; max: number }>> = {
  threshold: { min: -100, max: 0 },
  ratio: { min: 1, max: 20 },
  attack: { min: 0, max: 1 },
  release: { min: 0, max: 1 },
  knee: { min: 0, max: 40 },
};

const COMPRESSOR_PARAM_KEYS: ReadonlyArray<keyof CompressorParams> = [
  'threshold',
  'ratio',
  'attack',
  'release',
  'knee',
];

/**
 * Merges `patch` over `base`, clamping each value into its {@link COMPRESSOR_PARAM_RANGES} range; non-finite values
 * keep the base value.
 */
export function mergeCompressorParams(base: CompressorParams, patch: Partial<CompressorParams> = {}): CompressorParams {
  const merged = { ...base };
  for (const key of COMPRESSOR_PARAM_KEYS) {
    const value = patch[key];
    if (value === undefined || !Number.isFinite(value)) continue;
    const { min, max } = COMPRESSOR_PARAM_RANGES[key];
    merged[key] = Math.min(max, Math.max(min, value));
  }
  return merged;
}

/** Source bus a user volume applies to: `'key'` (player keysounds) or `'bgm'` (auto-triggered BGM). */
export type AudioBusChannel = 'key' | 'bgm';

/** Upper bound for a user bus volume (2 = +6 dB). */
export const MAX_BUS_VOLUME = 2;

/**
 * Sanitizes a user bus volume (linear, 1 = unity): non-finite → unity, negative → 0, and clamped to
 * {@link MAX_BUS_VOLUME} so a stray value can't blow the mix past the compressor stack's headroom.
 */
export function sanitizeBusVolume(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(MAX_BUS_VOLUME, Math.max(0, value));
}

/** Per-stage on/off state. Defaults to all `true` (every stage engaged). */
export interface CompressorStages {
  key: boolean;
  bgm: boolean;
  master: boolean;
}

/**
 * Single bus-mode handle. The keys are stable references that sample sources connect to (their own connections never
 * need to be touched after creation). `setMode(next)` re-routes the downstream stages without disturbing the
 * source-side wiring.
 *
 * `dispose()` tears down every node we created. The caller is responsible for stopping any in-flight `BufferSourceNode`
 * before disposing — those connect to `keyMixer` / `bgmMixer` so they'd otherwise survive into the next chart's bus and
 * play through.
 */
export interface AudioBusHandle {
  readonly keyMixer: GainNode;
  readonly bgmMixer: GainNode;
  /**
   * Final node before `audioContext.destination` — i.e. the stage the playback actually reaches the speakers from.
   * Exposed so external taps (recording, analyzers, level meters) can `connect` to their own destinations without
   * disrupting the main path.
   *
   * Internally a unity-gain `GainNode` that every mode (`'off'` / `'legacy'` / `'split'`) routes through. Unity gain
   * means the tap is acoustically transparent — even `'off'` mode's "raw signal" goes through it without level / phase
   * change. Recording therefore captures whatever the user is hearing regardless of the active compressor
   * configuration.
   */
  readonly outputNode: AudioNode;
  readonly mode: CompressorMode;
  setMode(next: CompressorMode): void;
  getMode(): CompressorMode;
  /**
   * Settles once the requested engine is in place: at once for `'native'`, after the worklet module loads for
   * `'low-latency'` (the bus runs on the native compressors until then). Never rejects. A play awaits it before its
   * chart starts, so the delay of the sound does not change mid-play.
   */
  readonly ready: Promise<void>;
  /**
   * Switches the compressor engine. Mid-play safe like {@link setMode}, though each compressor's gain starts over and
   * the sound moves by the difference in look-ahead. Resolves when the engine is in place (see {@link ready}).
   */
  setEngine(next: CompressorEngine): Promise<void>;
  /** The requested engine. */
  getEngine(): CompressorEngine;
  /** The engine the compressors run on now: `'native'` until the worklet loads, or when the context has none. */
  getActiveEngine(): CompressorEngine;
  /**
   * Toggle one compressor stage in `'split'` mode. With every stage off the split bus collapses to
   * `keyMixer → input trim → makeup → destination` and `bgmMixer → input trim → makeup → destination` (the per-bus /
   * master compressors are all bypassed but compressed-mode gain staging still applies, distinct from the global
   * `'off'` mode that bypasses everything).
   *
   * No-op in `'legacy'` / `'off'` modes — but the state is still remembered, so a later `setMode('split')` picks it up.
   */
  setStageEnabled(stage: CompressorStage, enabled: boolean): void;
  /**
   * Returns the cached stage flag. Reflects the **requested** state even when the active mode isn't `'split'` (so a UI
   * checkbox can round-trip its value through the bus without losing it on a temporary mode change).
   */
  getStageEnabled(stage: CompressorStage): boolean;
  /**
   * Sets the user volume of one source bus (linear, 1 = unity; see {@link sanitizeBusVolume}). Applied at the bus's
   * mixer on top of the headroom trim, ahead of every compressor stage, so it balances keysounds against BGM in every
   * routing mode and the recording tap captures the balance the user hears.
   */
  setBusVolume(channel: AudioBusChannel, value: number): void;
  /** Returns the current user volume of one source bus (default `1`). */
  getBusVolume(channel: AudioBusChannel): number;
  /**
   * Retunes one compressor live (see {@link mergeCompressorParams}); unspecified fields keep their current value. Works
   * whether or not the compressor is currently routed, so a later mode / stage switch picks the tuning up.
   */
  setCompressorParams(compressor: TunableCompressor, params: Partial<CompressorParams>): void;
  /** Returns the current parameters of one compressor. */
  getCompressorParams(compressor: TunableCompressor): CompressorParams;
  /**
   * Sets the chart-level master gain (BMS `#VOLWAV`). The value is a linear multiplier applied at a dedicated stage
   * that sits BEFORE the recording tap, so a chart authored with `#VOLWAV 80` runs at 80 % through every routing mode
   * and the recorder captures the same attenuated signal the user hears. Passing `1.0` (or omitting the field on the
   * chart) leaves the bus at unity. Negative / non-finite inputs are clamped to `0`.
   */
  setMasterGain(value: number): void;
  /** Returns the currently-applied chart master gain (default `1.0`). */
  getMasterGain(): number;
  /**
   * Sets the play's loudness normalization gain (linear, 1 = off; see `runtime/loudness.ts`). It multiplies the chart
   * master gain at the same stage, after every compressor and before the recording tap, so the recorder captures the
   * normalized mix the user hears. Set it before the chart starts: it applies at once, with no ramp. Non-finite or
   * non-positive values mean unity.
   */
  setNormalizationGain(value: number): void;
  /** Returns the loudness normalization gain in force (default `1.0`). */
  getNormalizationGain(): number;
  /**
   * Fades the **audible** signal path (post-tap, just before `audioContext.destination`) toward `targetGain` over
   * `durationMs`. Used by the gameplay scene's exit transition so the audio dies in lock-step with the screen's
   * `#FADEOUT` alpha animation.
   *
   * Crucially, this stage sits AFTER the recording tap — so a recording in progress keeps capturing the unattenuated
   * mix while the speaker output dips to silence. That matches the user expectation that "saved WAV ≈ what the chart
   * sounds like in full", not "what the user heard during a partial play / abort".
   *
   * Idempotent re-calls re-anchor the ramp at the current value, so a frantic second ESC press just continues the
   * existing fade rather than producing a stair-step.
   */
  fadeOutAudibleTo(targetGain: number, durationMs: number): void;
  /**
   * Restores the post-tap fade gain to unity immediately. The gameplay scene calls this when it cancels an in-flight
   * fade (e.g. a pause that the user then unpauses by mashing keys instead of letting the exit timeline complete) so
   * subsequent audio plays at full level again.
   */
  resetFadeGain(): void;
  /**
   * Disconnects the bus. Where its compressors run in an audio worklet, the promise resolves once their processors have
   * ended; close the context only then (`closePlayAudioGraph`).
   */
  dispose(): Promise<void> | undefined;
}

export interface BuildAudioBusOptions {
  /**
   * Initial per-stage flags (only relevant in `'split'` mode). Missing fields default to `true`. Used by hosts that
   * surface a UI for per-stage bypass and want the bus's state to come up matching the pre-mount UI selection.
   */
  initialStages?: Partial<CompressorStages>;
  /** Initial user volume per source bus (linear, 1 = unity). Missing fields default to `1`. */
  initialVolumes?: Partial<Record<AudioBusChannel, number>>;
  /** The compressor engine (default `'low-latency'`). */
  initialEngine?: CompressorEngine;
  /** Initial parameter overrides per compressor, merged over {@link DEFAULT_COMPRESSOR_PARAMS}. */
  initialCompressorParams?: Partial<Record<TunableCompressor, Partial<CompressorParams>>>;
  /**
   * The node the audible path ends in, instead of the context's master output (`masterOutput`). The loudness analysis
   * renders into an `OfflineAudioContext`'s destination this way, before the player's master volume.
   */
  output?: AudioNode;
}

/**
 * Builds the audio bus and connects it to `audioContext.destination`. Sample sources should connect to `keyMixer`
 * (player input keysounds) or `bgmMixer` (auto-triggered BGM) and never directly to the destination — that bypasses
 * every compressor stage and the `setMode` toggle won't reach those samples.
 *
 * `initialMode` is the starting mode. Most callers pass `'split'`; the player's `?compressor=...` flag can pass
 * `'legacy'` or `'off'` for A/B comparison.
 */
export function buildAudioBus(
  audioContext: AudioContext,
  initialMode: CompressorMode = 'split',
  options: BuildAudioBusOptions = {},
): AudioBusHandle {
  const keyMixer = audioContext.createGain();
  const bgmMixer = audioContext.createGain();
  // Sub-unity mixer gain so multiple simultaneous samples don't sum past full scale before the compressor stack has a
  // chance to react. See `MIXER_HEADROOM_GAIN_LINEAR` for why ~−6 dB.
  // The user's per-bus volume rides on the same gain, so it sits ahead of every compressor stage.
  const volumes: Record<AudioBusChannel, number> = {
    key: sanitizeBusVolume(options.initialVolumes?.key ?? 1),
    bgm: sanitizeBusVolume(options.initialVolumes?.bgm ?? 1),
  };
  keyMixer.gain.value = MIXER_HEADROOM_GAIN_LINEAR * volumes.key;
  bgmMixer.gain.value = MIXER_HEADROOM_GAIN_LINEAR * volumes.bgm;
  const keyCompressorInput = audioContext.createGain();
  const bgmCompressorInput = audioContext.createGain();
  keyCompressorInput.gain.value = COMPRESSOR_INPUT_TRIM_GAIN_LINEAR;
  bgmCompressorInput.gain.value = COMPRESSOR_INPUT_TRIM_GAIN_LINEAR;
  // Per-bus compressors plus the master — created up front, wired in/out by `applyMode`. Held even when the active mode
  // doesn't use them so the next `setMode` call can splice them back in without re-creating Web Audio nodes (cheap, but
  // recreating would also reset their internal envelope state which wastes any "warm" gain reduction the mode switch
  // could otherwise preserve).
  const { compressorParams, compressorNodes } = createBusCompressors(audioContext, options.initialCompressorParams);
  // The low-latency engine's nodes, created once its worklet module has loaded into the context.
  let lowLatencyNodes: Record<TunableCompressor, AudioWorkletNode> | undefined;
  let requestedEngine: CompressorEngine = options.initialEngine ?? 'low-latency';
  let disposed = false;
  const makeup = audioContext.createGain();
  makeup.gain.value = MASTER_MAKEUP_GAIN_LINEAR;
  // BMS spec — `#VOLWAV <0..ZZ>` declares the chart's master volume scaling (100 = unity). Implemented as a dedicated
  // gain node placed BEFORE the universal tap so every routing mode (`'off'` / `'legacy'` / `'split'`) feels the
  // attenuation, and the recording tap captures the post-`#VOLWAV` signal — i.e. what the user actually hears.
  // Initialized to unity so charts that omit `#VOLWAV` (or run outside a chart context) are unaffected.
  const masterGain = audioContext.createGain();
  masterGain.gain.value = 1.0;
  // Universal output tap. Every mode routes through this unity- gain node before reaching `audioContext.destination`,
  // so external consumers (the recorder, future analyzers, level meters) can `connect` to a single stable point and
  // capture whatever the user is hearing — including `'off'` mode where the makeup gain is bypassed for the audible
  // path. Unity gain means the tap is acoustically transparent: it sums its inputs with no level / phase change, so the
  // "raw signal" intent of `'off'` is preserved.
  const tap = audioContext.createGain();
  tap.gain.value = 1.0;
  // Post-tap fade gain. Splits the "audible" path (which goes to the destination) from the "recording" path (taps off
  // `tap`), so an exit-sequence fade-out can dip the speakers to silence without also pulling the recording mix down.
  // Initialized to unity so steady-state playback is acoustically transparent.
  const exitFadeGain = audioContext.createGain();
  exitFadeGain.gain.value = 1.0;
  masterGain.connect(tap);
  tap.connect(exitFadeGain);
  exitFadeGain.connect(options.output ?? masterOutput(audioContext));
  // `makeup → masterGain → tap` is wired once and never re-disconnected; modes that use makeup (legacy / split) just
  // connect their last compressor to makeup and let the rest of the chain ride.
  makeup.connect(masterGain);
  const routingNodes: AudioBusRoutingNodes = {
    keyMixer,
    bgmMixer,
    keyCompressorInput,
    bgmCompressorInput,
    compressorNodes,
    makeup,
    masterGain,
  };

  /** `#VOLWAV` and the loudness normalization gain: the master-gain stage applies their product. */
  let chartMasterGain = 1;
  let normalizationGain = 1;
  const applyMasterStageGain = (): void => {
    const param = masterGain.gain;
    const value = chartMasterGain * normalizationGain;
    const now = audioContext.currentTime;
    param.cancelScheduledValues?.(now);
    if (param.setValueAtTime !== undefined) param.setValueAtTime(value, now);
    param.value = value;
  };

  let activeMode: CompressorMode = initialMode;

  /** The compressors the routing threads through: the worklet's once loaded and requested, else the native ones. */
  function activeCompressors(): Record<TunableCompressor, AudioNode> {
    return requestedEngine === 'low-latency' && lowLatencyNodes !== undefined ? lowLatencyNodes : compressorNodes;
  }

  /** Puts the requested engine in place, loading the worklet first when it needs it. */
  async function applyEngine(): Promise<void> {
    if (requestedEngine === 'low-latency' && lowLatencyNodes === undefined) {
      if (!isLowLatencyCompressorLoaded(audioContext) && !(await loadLowLatencyCompressor(audioContext))) return;
      if (disposed || requestedEngine !== 'low-latency' || lowLatencyNodes !== undefined) return;
      lowLatencyNodes = createLowLatencyNodes();
    }
    if (!disposed) applyRouting();
  }

  function createLowLatencyNodes(): Record<TunableCompressor, AudioWorkletNode> {
    // The stage each path ends in soft-clips: it has no look-ahead to bring the gain down before a peak.
    const create = (compressor: TunableCompressor, softClip: boolean): AudioWorkletNode =>
      createLowLatencyCompressorNode(audioContext, { params: compressorParams[compressor], softClip });
    return {
      key: create('key', false),
      bgm: create('bgm', false),
      master: create('master', true),
      legacy: create('legacy', true),
    };
  }

  // Stage on/off state. Persisted across mode changes so a UI checkbox can flip the architecture mid-play without
  // forgetting which stages the user had disabled. `initialStages` lets the host seed this from a pre-mount UI
  // selection.
  const stages: CompressorStages = {
    key: options.initialStages?.key ?? true,
    bgm: options.initialStages?.bgm ?? true,
    master: options.initialStages?.master ?? true,
  };
  applyRouting();
  // Synchronous when the module is already in this context, so a later play's bus starts on its engine.
  if (requestedEngine === 'low-latency' && isLowLatencyCompressorLoaded(audioContext)) {
    lowLatencyNodes = createLowLatencyNodes();
    applyRouting();
  }
  let ready: Promise<void> = applyEngine();

  /**
   * Rebuilds every downstream edge based on the current `activeMode` + `stages` ({@link routeAudioBus}).
   */
  function applyRouting(): void {
    routeAudioBus(routingNodes, lowLatencyNodes, activeCompressors(), activeMode, stages);
  }

  return {
    keyMixer,
    bgmMixer,
    outputNode: tap,
    get mode(): CompressorMode {
      return activeMode;
    },
    setMode(next: CompressorMode): void {
      if (activeMode === next) return;
      activeMode = next;
      applyRouting();
    },
    getMode(): CompressorMode {
      return activeMode;
    },
    get ready(): Promise<void> {
      return ready;
    },
    setEngine(next: CompressorEngine): Promise<void> {
      if (requestedEngine === next) return ready;
      requestedEngine = next;
      ready = applyEngine();
      return ready;
    },
    getEngine(): CompressorEngine {
      return requestedEngine;
    },
    getActiveEngine(): CompressorEngine {
      return requestedEngine === 'low-latency' && lowLatencyNodes !== undefined ? 'low-latency' : 'native';
    },
    setStageEnabled(stage: CompressorStage, enabled: boolean): void {
      if (stages[stage] === enabled) return;
      stages[stage] = enabled;
      // Only re-route when the active mode is one that uses stage flags. Persisting the flag for legacy/off is the
      // right thing — see the doc comment on `setStageEnabled`.
      if (activeMode === 'split') {
        applyRouting();
      }
    },
    getStageEnabled(stage: CompressorStage): boolean {
      return stages[stage];
    },
    setBusVolume(channel: AudioBusChannel, value: number): void {
      volumes[channel] = sanitizeBusVolume(value);
      (channel === 'key' ? keyMixer : bgmMixer).gain.value = MIXER_HEADROOM_GAIN_LINEAR * volumes[channel];
    },
    getBusVolume(channel: AudioBusChannel): number {
      return volumes[channel];
    },
    setCompressorParams(compressor: TunableCompressor, params: Partial<CompressorParams>): void {
      compressorParams[compressor] = mergeCompressorParams(compressorParams[compressor], params);
      applyCompressorParams(compressorNodes[compressor], compressorParams[compressor]);
      if (lowLatencyNodes !== undefined) {
        setLowLatencyCompressorParams(lowLatencyNodes[compressor], compressorParams[compressor]);
      }
    },
    getCompressorParams(compressor: TunableCompressor): CompressorParams {
      return { ...compressorParams[compressor] };
    },
    setMasterGain(value: number): void {
      chartMasterGain = sanitizeMasterGain(value);
      applyMasterStageGain();
    },
    getMasterGain(): number {
      return chartMasterGain;
    },
    setNormalizationGain(value: number): void {
      normalizationGain = Number.isFinite(value) && value > 0 ? value : 1;
      applyMasterStageGain();
    },
    getNormalizationGain(): number {
      return normalizationGain;
    },
    fadeOutAudibleTo(targetGain: number, durationMs: number): void {
      fadeGainTo(audioContext, exitFadeGain.gain, targetGain, durationMs);
    },
    resetFadeGain(): void {
      const now = audioContext.currentTime;
      const param = exitFadeGain.gain;
      param.cancelScheduledValues(now);
      param.setValueAtTime(1, now);
    },
    dispose(): Promise<void> | undefined {
      disposed = true;
      const ended = lowLatencyNodes && Object.values(lowLatencyNodes).map(disposeLowLatencyCompressorNode);
      lowLatencyNodes = undefined;
      try {
        keyMixer.disconnect();
        bgmMixer.disconnect();
        keyCompressorInput.disconnect();
        bgmCompressorInput.disconnect();
        compressorNodes.key.disconnect();
        compressorNodes.bgm.disconnect();
        compressorNodes.master.disconnect();
        compressorNodes.legacy.disconnect();
        makeup.disconnect();
        masterGain.disconnect();
        tap.disconnect();
        exitFadeGain.disconnect();
      } catch {
        // `disconnect()` throws when called on an already-disposed node. Swallowing is safe — `dispose()` is idempotent
        // and the only thing the caller cares about is "no future outputs from this bus".
      }
      return ended && Promise.all(ended).then(() => undefined);
    },
  };
}

/** The nodes {@link routeAudioBus} rewires between the source mixers and the master-gain stage. */
interface AudioBusRoutingNodes {
  readonly keyMixer: GainNode;
  readonly bgmMixer: GainNode;
  readonly keyCompressorInput: GainNode;
  readonly bgmCompressorInput: GainNode;
  readonly compressorNodes: Record<TunableCompressor, DynamicsCompressorNode>;
  readonly makeup: GainNode;
  readonly masterGain: GainNode;
}

/**
 * Rebuilds every downstream edge of a bus for `mode` + `stages`, through the `active` compressors. Source-side
 * connections (TO `keyMixer` / `bgmMixer`) stay untouched because `disconnect()` only removes a node's **outgoing**
 * edges, and we never disconnect on the source-side mixers' inputs.
 */
function routeAudioBus(
  nodes: AudioBusRoutingNodes,
  lowLatencyNodes: Record<TunableCompressor, AudioWorkletNode> | undefined,
  active: Record<TunableCompressor, AudioNode>,
  mode: CompressorMode,
  stages: CompressorStages,
): void {
  nodes.keyMixer.disconnect();
  nodes.bgmMixer.disconnect();
  nodes.keyCompressorInput.disconnect();
  nodes.bgmCompressorInput.disconnect();
  for (const node of Object.values(nodes.compressorNodes)) node.disconnect();
  if (lowLatencyNodes !== undefined) for (const node of Object.values(lowLatencyNodes)) node.disconnect();
  if (mode === 'off') {
    // Bypass every compressor + makeup — but route through the master-gain (#VOLWAV) and shared `tap` nodes anyway so
    // the recorder (and any other tap-side consumer) sees the signal. `tap.gain = 1.0` keeps this transparent for the
    // audible path; only `#VOLWAV` modulates volume here.
    nodes.keyMixer.connect(nodes.masterGain);
    nodes.bgmMixer.connect(nodes.masterGain);
    return;
  }
  if (mode === 'legacy') {
    // keyMixer + bgmMixer → input trim → legacyComp → makeup → destination. Stage toggles are intentionally ignored
    // here — legacy is a single-comp architecture, "disable key only" doesn't map onto its topology. The flags
    // persist so toggling back to split mode picks them up.
    nodes.keyMixer.connect(nodes.keyCompressorInput);
    nodes.bgmMixer.connect(nodes.bgmCompressorInput);
    nodes.keyCompressorInput.connect(active.legacy);
    nodes.bgmCompressorInput.connect(active.legacy);
    active.legacy.connect(nodes.makeup);
    return;
  }
  // 'split' — 3-stage architecture with per-stage bypass.
  //
  // `stages.key` — engage `keyComp` (else key input-trim skips ahead) `stages.bgm` — engage `bgmComp` (else BGM
  // input-trim skips ahead) `stages.master` — engage `masterComp` (else key/BGM tails meet at `makeup`)
  //
  // The branch graph stays the same shape; only which intermediate node each path threads through changes.
  // Sample-source mixers never see the difference.
  nodes.keyMixer.connect(nodes.keyCompressorInput);
  nodes.bgmMixer.connect(nodes.bgmCompressorInput);
  const keyTail: AudioNode = stages.key ? active.key : nodes.keyCompressorInput;
  const bgmTail: AudioNode = stages.bgm ? active.bgm : nodes.bgmCompressorInput;
  if (stages.key) nodes.keyCompressorInput.connect(active.key);
  if (stages.bgm) nodes.bgmCompressorInput.connect(active.bgm);
  if (stages.master) {
    keyTail.connect(active.master);
    bgmTail.connect(active.master);
    active.master.connect(nodes.makeup);
  } else {
    keyTail.connect(nodes.makeup);
    bgmTail.connect(nodes.makeup);
  }
}

/** Moves an exit fade gain toward `targetGain` over `durationMs` (`AudioBusHandle.fadeOutAudibleTo`). */
function fadeGainTo(audioContext: BaseAudioContext, param: AudioParam, targetGain: number, durationMs: number): void {
  // Re-anchor the ramp at the current value so chained fade-out calls don't snap back to the previous setpoint.
  // `cancelScheduledValues` discards any in-flight ramp, then `setValueAtTime(currentValue, now)` pins the curve to
  // the present audible level before linearly tweening to the target — chosen `linearRampToValueAtTime` over
  // `exponentialRampToValueAtTime` because the screen overlay animates linearly, and we want the visible / audible
  // fades to feel synchronized rather than the audio dying off ahead of the screen.
  const now = audioContext.currentTime;
  const safeTarget = Number.isFinite(targetGain) ? Math.max(0, targetGain) : 0;
  const safeDurationSeconds = Number.isFinite(durationMs) ? Math.max(0, durationMs) / 1000 : 0;
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  if (safeDurationSeconds <= 0) {
    // Zero / negative duration → snap immediately. Avoids `linearRampToValueAtTime` being called with `endTime ===
    // now` which the spec leaves implementation-defined.
    param.setValueAtTime(safeTarget, now);
    return;
  }
  param.linearRampToValueAtTime(safeTarget, now + safeDurationSeconds);
}

/** A chart master gain (`#VOLWAV`) safe for an `AudioParam`. */
function sanitizeMasterGain(value: number): number {
  // Sanitize pathological inputs — `#VOLWAV` is documented as `0..ZZ` (linear-scale BMS units, 100 = unity, > 100
  // boosts the chart above unity), but a malformed chart could emit NaN / Infinity / negative numbers that would
  // otherwise propagate into a Web Audio AudioParam and produce silent failure or a runtime exception. Non-finite →
  // unity (no surprise scaling); negative-finite → 0 (silence is the safer interpretation of a negative gain).
  let sanitized: number;
  if (!Number.isFinite(value)) {
    sanitized = 1.0;
  } else if (value < 0) {
    sanitized = 0;
  } else {
    sanitized = value;
  }
  return sanitized;
}

/**
 * The bus's compressors, from their factory tuning with `overrides` merged over it: the per-bus ones plus the master,
 * and the legacy one.
 */
function createBusCompressors(
  audioContext: AudioContext,
  overrides: Partial<Record<TunableCompressor, Partial<CompressorParams>>> | undefined,
): {
  compressorParams: Record<TunableCompressor, CompressorParams>;
  compressorNodes: Record<TunableCompressor, DynamicsCompressorNode>;
} {
  // Without overrides each compressor just starts from a copy of its factory tuning (no merge pass).
  const initialParams = (base: CompressorParams, patch: Partial<CompressorParams> | undefined): CompressorParams =>
    patch ? mergeCompressorParams(base, patch) : { ...base };
  const compressorParams: Record<TunableCompressor, CompressorParams> = {
    key: initialParams(KEY_BUS_COMPRESSOR_PARAMS, overrides?.key),
    bgm: initialParams(BGM_BUS_COMPRESSOR_PARAMS, overrides?.bgm),
    master: initialParams(MASTER_BUS_COMPRESSOR_PARAMS, overrides?.master),
    legacy: initialParams(LEGACY_COMPRESSOR_PARAMS, overrides?.legacy),
  };
  const keyComp = createCompressor(audioContext, compressorParams.key);
  const bgmComp = createCompressor(audioContext, compressorParams.bgm);
  const masterComp = createCompressor(audioContext, compressorParams.master);
  // Legacy mode reuses a single compressor with the original pre-split params. Distinct node from the master so
  // swapping modes doesn't have to mutate AudioParam values mid-chart.
  const legacyComp = createCompressor(audioContext, compressorParams.legacy);
  return { compressorParams, compressorNodes: { key: keyComp, bgm: bgmComp, master: masterComp, legacy: legacyComp } };
}

function createCompressor(audioContext: AudioContext, params: CompressorParams): DynamicsCompressorNode {
  const node = audioContext.createDynamicsCompressor();
  applyCompressorParams(node, params);
  return node;
}

function applyCompressorParams(node: DynamicsCompressorNode, params: CompressorParams): void {
  node.threshold.value = params.threshold;
  node.ratio.value = params.ratio;
  node.attack.value = params.attack;
  node.release.value = params.release;
  node.knee.value = params.knee;
}

/**
 * Parses a `?compressor=...` URL search-param value into a valid {@link CompressorMode}, or `undefined` when the value
 * is missing / unrecognized so callers can fall through to their default. The player passes the URL's
 * `searchParams.get('compressor')` here at mount time.
 */
export function parseCompressorMode(raw: string | null | undefined): CompressorMode | undefined {
  if (raw === null || raw === undefined) return undefined;
  const lower = raw.trim().toLowerCase();
  if (lower === 'split' || lower === 'legacy' || lower === 'off') {
    return lower;
  }
  return undefined;
}

/**
 * Parses a stored or URL compressor engine value into a {@link CompressorEngine}, or `undefined` when it is missing or
 * unrecognized.
 */
export function parseCompressorEngine(raw: string | null | undefined): CompressorEngine | undefined {
  if (raw === null || raw === undefined) return undefined;
  const lower = raw.trim().toLowerCase();
  return lower === 'low-latency' || lower === 'native' ? lower : undefined;
}
