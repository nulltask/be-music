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
}

/** A play's audio graph: its own AudioContext and the bus every chart sample plays through. */
export interface PlayAudioGraph {
  audioContext: AudioContext;
  audioBus: AudioBusHandle;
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
  // Most browsers start a context suspended, and its first `node.start()` then waits while the graph ramps up. We are
  // inside the gesture chain that started the play, so resuming now pre-warms it; a refusal is harmless.
  void audioContext.resume().catch(() => undefined);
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
