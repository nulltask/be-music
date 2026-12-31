// A play's own audio graph: its `interactive` AudioContext and the bus every chart sample plays through. The audio
// service opens it for a play (`openPlayGraph`, ADR 0007), and a play without the service builds it directly; the
// chart's samples are decoded into it by `chart/play-audio.ts`.

import { volWAVToLinearGain } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { logger } from '../logger.ts';
import { buildAudioBus, type AudioBusHandle, type BuildAudioBusOptions, type CompressorMode } from './audio-bus.ts';

const log = logger('play-audio');

/**
 * How large a buffer a play's AudioContext renders through. `'standard'` (default) asks for `latencyHint:
 * 'interactive'`; `'small'` asks for the smallest one the browser offers (`latencyHint: 0`). In Chromium on macOS that
 * halves the buffer from 256 to 128 frames and shortens the output latency by 5–7 ms (about 24 ms to about 18.5 ms), at
 * the cost of less headroom: a moment of heavy work, such as loading, can drop out. Where the browser has no smaller
 * buffer, both behave the same.
 */
export type AudioOutputBuffer = 'standard' | 'small';

/** The `latencyHint` a play's AudioContext asks for with `buffer` ({@link AudioOutputBuffer}). */
export function audioOutputBufferLatencyHint(
  buffer: AudioOutputBuffer | undefined,
): AudioContextLatencyCategory | number {
  return buffer === 'small' ? 0 : 'interactive';
}

/** Options for {@link createPlayAudioGraph} beyond the bus. */
export interface PlayAudioGraphOptions {
  /** The context's buffer ({@link AudioOutputBuffer}); `'standard'` when omitted. */
  readonly outputBuffer?: AudioOutputBuffer;
  /**
   * Whether the play is paused: its context then stays as it is until the play goes on. A context that does not run
   * while the play is not paused is resumed, so a play that suspends its context has to say when it does.
   */
  readonly isPaused?: () => boolean;
}

/** A play's audio graph: its own AudioContext and the bus every chart sample plays through. */
export interface PlayAudioGraph {
  audioContext: AudioContext;
  audioBus: AudioBusHandle;
}

/**
 * What a visitor does that lets a browser start audio: a key, the end of a touch or a click. A finger's `pointerdown`
 * does not count, a mouse's does.
 */
const ACTIVATION_EVENTS = ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click'] as const;

/** What tells that the page is in front again, where a browser may take back what stopped a context. */
const RETURN_EVENTS = ['visibilitychange', 'pageshow', 'focus'] as const;

/**
 * Keeps a play's context running while the play is not paused. A play follows its context's clock, so it stands still
 * with a context that does not run:
 *
 * - The browser refuses to start it. Safari does while the finger that opened the play is still down, and some seconds
 *   after the last touch, as when a replay is prepared at the end of a play.
 * - The browser stops one that ran (`interrupted` or `suspended`): a phone call, Siri or another app takes the audio, or
 *   the output device changes.
 *
 * The context is resumed at once, and where the browser refuses that, when the page is in front again and at each of
 * the visitor's activations until it runs. `isPaused` tells a context the play suspended itself from one the browser
 * stopped. The listeners end with the context.
 */
export function keepContextRunning(context: AudioContext, isPaused: () => boolean = () => false): void {
  const resume = (): void => {
    void context.resume().catch(() => undefined);
  };
  resume();
  if (typeof window === 'undefined') return;
  const listening = new AbortController();
  const check = (): void => {
    if (context.state === 'closed') listening.abort();
    else if (context.state !== 'running' && !isPaused()) resume();
  };
  context.addEventListener('statechange', check, { signal: listening.signal });
  for (const type of [...ACTIVATION_EVENTS, ...RETURN_EVENTS]) {
    window.addEventListener(type, check, { capture: true, passive: true, signal: listening.signal });
  }
}

/** How long {@link closePlayAudioGraph} waits for the bus to end before it closes the context anyway. */
const BUS_END_TIMEOUT_MS = 500;

/**
 * Closes a play's bus and context, its sources stopped before. The bus ends first: a context closed while the bus's
 * processors still run keeps them, and they keep it, for as long as the page lives.
 */
export function closePlayAudioGraph(graph: {
  readonly audioContext: AudioContext | undefined;
  readonly audioBus: Pick<AudioBusHandle, 'dispose'> | undefined;
}): void {
  const { audioContext, audioBus } = graph;
  const ended = audioBus?.dispose();
  if (audioContext === undefined) return;
  const close = (): void => {
    void audioContext.close().catch(() => undefined);
  };
  if (ended === undefined) {
    close();
    return;
  }
  // The processors end as the context renders. A paused play's does not, and with its bus gone it is silent.
  if (audioContext.state === 'suspended') void audioContext.resume().catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, BUS_END_TIMEOUT_MS);
  });
  void Promise.race([ended, timeout]).then(() => {
    clearTimeout(timer);
    close();
  });
}

/**
 * Builds a play's AudioContext and audio bus, with the chart's `#VOLWAV` master volume applied (only for 0 < n < 200,
 * as beatoraja does; other charts stay at unity), so every sample and the recorder see the post-`#VOLWAV` mix.
 */
export function createPlayAudioGraph(
  chart: BeMusicJSON,
  compressorMode: CompressorMode,
  busOptions?: BuildAudioBusOptions,
  graphOptions: PlayAudioGraphOptions = {},
): PlayAudioGraph {
  // `interactive` asks for a low round-trip latency (keypress → audible sample is what a rhythm game feels); a small
  // output buffer asks for the lowest the browser offers.
  const latencyHint = audioOutputBufferLatencyHint(graphOptions.outputBuffer);
  const audioContext = new AudioContext({ latencyHint });
  // Most browsers start a context suspended, and its first `node.start()` then waits while the graph ramps up. Inside
  // the gesture that started the play, resuming now pre-warms it.
  keepContextRunning(audioContext, graphOptions.isPaused);
  log.info('AudioContext ready', {
    latencyHint,
    sampleRate: audioContext.sampleRate,
    state: audioContext.state,
    baseLatencyMs: typeof audioContext.baseLatency === 'number' ? +(audioContext.baseLatency * 1000).toFixed(2) : 'n/a',
    outputLatencyMs:
      typeof audioContext.outputLatency === 'number' ? +(audioContext.outputLatency * 1000).toFixed(2) : 'n/a',
  });
  const audioBus = buildAudioBus(audioContext, compressorMode, busOptions);
  audioBus.setMasterGain(volWAVToLinearGain(chart.bms.volWAV));
  return { audioContext, audioBus };
}
