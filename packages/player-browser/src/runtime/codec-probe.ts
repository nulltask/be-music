/**
 * Whether this browser decodes a codec where the player decodes its keysounds (`decodeAudioData`). What a media
 * element says it plays is another decoder's answer, so the probe decodes a short sound.
 */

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
