/**
 * Whether this browser decodes a codec where the player decodes its keysounds (`decodeAudioData`). What a media
 * element says it plays is another decoder's answer, so the probe decodes a short sound.
 */

import { OGG_VORBIS_PROBE, OGG_VORBIS_PROBE_ONSET_FRAME, OGG_VORBIS_PROBE_SAMPLE_RATE } from './vorbis-probe-sound.ts';

/** 40 ms of a 440 Hz tone as Ogg Opus: 213 bytes, encoded by the FFmpeg the Be-Music Registry pins. */
const OGG_OPUS_PROBE =
  'T2dnUwACAAAAAAAAAAAAAAAAAAAAAAIotXIBE09wdXNIZWFkAQE4AYC7AAAAAABPZ2dTAAAAAAAAAAAAAAAAAAABAAAASZW+VAEuT3B1c1RhZ3MGAAAA' +
  'ZmZtcGVnAQAAABQAAABlbmNvZGVyPUxhdmMgbGlib3B1c09nZ1MABLgIAAAAAAAAAAAAAAIAAACYEHq1AxcXEAiC4jRFRViat+CJQ2RKCDDjIyAQCU7O' +
  'CKNA6AM8NKJCk+q6gMzANZz0CUy0vRkIBleqwS5QCSYTlfEuiRTg';

/** Decodes encoded audio and resolves with the number of sample frames it held, as `decodeAudioData` does. */
export type AudioProbeDecoder = (bytes: ArrayBuffer) => Promise<number>;

/** The browser's decoder, on a context that never plays; undefined where there is no Web Audio (Node). */
function offlineDecoder(): AudioProbeDecoder | undefined {
  const Context = (globalThis as { OfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext;
  if (Context === undefined) return undefined;
  return async (bytes) => (await new Context(1, 1, 48_000).decodeAudioData(bytes)).length;
}

/**
 * Whether `decodeAudioData` decodes Ogg Opus here: Chrome and Firefox do, and Safari from 18.4. A decode that rejects
 * or holds no samples, or a page without Web Audio, counts as no.
 */
export async function canDecodeOggOpus(decode: AudioProbeDecoder | undefined = offlineDecoder()): Promise<boolean> {
  if (decode === undefined) return false;
  try {
    const bytes = Uint8Array.from(atob(OGG_OPUS_PROBE), (character) => character.charCodeAt(0));
    return (await decode(bytes.buffer)) > 0;
  } catch {
    return false;
  }
}

/** Decodes encoded audio at `sampleRate` and resolves with its first channel, as `decodeAudioData` returns it. */
export type AudioProbeSampleDecoder = (bytes: ArrayBuffer, sampleRate: number) => Promise<Float32Array>;

function offlineSampleDecoder(): AudioProbeSampleDecoder | undefined {
  const Context = (globalThis as { OfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext;
  if (Context === undefined) return undefined;
  return async (bytes, sampleRate) => (await new Context(1, 1, sampleRate).decodeAudioData(bytes)).getChannelData(0);
}

/** How far the tone may start from where libvorbis puts it: lossy pre-echo is a few frames, a cut start 128 or more. */
const VORBIS_ONSET_TOLERANCE_FRAMES = 64;

/**
 * Whether `decodeAudioData` keeps the start of an Ogg Vorbis sound. Chrome and Firefox do. Safari (measured on 27.2)
 * drops the first 128 frames of nearly every file, and of a keysound whose audio fits one Ogg page also as many frames
 * as the stream trims from its end. The probe decodes such a sound and looks for the frame its tone starts on.
 *
 * A decode that rejects, or a page without Web Audio, counts as kept: there is no native decode to route around.
 */
export async function decodesOggVorbisFromStart(
  decode: AudioProbeSampleDecoder | undefined = offlineSampleDecoder(),
): Promise<boolean> {
  if (decode === undefined) return true;
  try {
    const bytes = Uint8Array.from(atob(OGG_VORBIS_PROBE), (character) => character.charCodeAt(0));
    const samples = await decode(bytes.buffer, OGG_VORBIS_PROBE_SAMPLE_RATE);
    const onset = samples.findIndex((sample) => Math.abs(sample) > 0.25);
    return onset >= 0 && Math.abs(onset - OGG_VORBIS_PROBE_ONSET_FRAME) <= VORBIS_ONSET_TOLERANCE_FRAMES;
  } catch {
    return true;
  }
}
