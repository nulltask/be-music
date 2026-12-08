/**
 * The one place the player decodes a sound file to an `AudioBuffer`. The browser decodes it (`decodeAudioData`),
 * except Ogg Vorbis where the browser's decoder cuts the start of the sound: there libvorbis decodes it
 * (`vorbis-decode.ts`). A stream at another rate than the context's then goes through `decodeAudioData` as a float
 * WAV, so the browser resamples it as it resamples every other sound.
 */

import { runBrowserTask } from '../compute/index.ts';
import { logger } from '../logger.ts';
import { decodesOggVorbisFromStart } from './codec-probe.ts';
import { decodeVorbisTask, isOggVorbis, type DecodedVorbis } from './vorbis-decode.ts';

const log = logger('audio-decode');

/** What `decodeAudioBytes` needs of a context: a live `AudioContext` and an `OfflineAudioContext` both have it. */
export type AudioDecodeContext = Pick<BaseAudioContext, 'decodeAudioData' | 'createBuffer' | 'sampleRate'>;

export interface AudioDecodeDependencies {
  /** Whether the browser's own Ogg Vorbis decode keeps the start of the sound. Asked once. */
  nativeVorbisKeepsStart: () => Promise<boolean>;
  decodeVorbis: (bytes: Uint8Array) => Promise<DecodedVorbis>;
}

/** PCM as a 32-bit float WAV file: what a browser decodes without touching a sample. */
export function encodeFloatWAV(channels: readonly Float32Array[], sampleRate: number): ArrayBuffer {
  const frames = channels[0]?.length ?? 0;
  const blockAlign = channels.length * 4;
  const view = new DataView(new ArrayBuffer(44 + frames * blockAlign));
  const ascii = (offset: number, text: string): void => {
    for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index));
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + frames * blockAlign, true);
  ascii(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  // Format 3: IEEE float.
  view.setUint16(20, 3, true);
  view.setUint16(22, channels.length, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 32, true);
  ascii(36, 'data');
  view.setUint32(40, frames * blockAlign, true);
  let offset = 44;
  for (let frame = 0; frame < frames; frame += 1) {
    for (const channel of channels) {
      view.setFloat32(offset, channel[frame]!, true);
      offset += 4;
    }
  }
  return view.buffer;
}

const browserDependencies: AudioDecodeDependencies = {
  nativeVorbisKeepsStart: () => decodesOggVorbisFromStart(),
  decodeVorbis: (bytes) => runBrowserTask('decode-vorbis', { bytes }, () => decodeVorbisTask({ bytes })),
};

/** Builds the decoder; `createAudioDecoder()` is the browser's, and a test passes its own dependencies. */
export function createAudioDecoder(
  dependencies: AudioDecodeDependencies = browserDependencies,
): (context: AudioDecodeContext, bytes: Uint8Array) => Promise<AudioBuffer> {
  let keepsStart: Promise<boolean> | undefined;
  const decodeVorbis = async (context: AudioDecodeContext, bytes: Uint8Array): Promise<AudioBuffer> => {
    const decoded = await dependencies.decodeVorbis(bytes);
    // An `AudioBufferSourceNode` would also play a buffer at another rate, but it interpolates more coarsely than
    // `decodeAudioData` resamples, and the player keeps its samples at the context's rate.
    if (decoded.sampleRate !== context.sampleRate) {
      return context.decodeAudioData(encodeFloatWAV(decoded.channels, decoded.sampleRate));
    }
    const buffer = context.createBuffer(decoded.channels.length, decoded.channels[0]!.length, decoded.sampleRate);
    decoded.channels.forEach((channel, index) => buffer.getChannelData(index).set(channel));
    return buffer;
  };
  return async (context, bytes) => {
    if (isOggVorbis(bytes)) {
      keepsStart ??= dependencies.nativeVorbisKeepsStart();
      if (!(await keepsStart)) {
        try {
          return await decodeVorbis(context, bytes);
        } catch (error) {
          // A stream libvorbis refuses may still play through the browser, start cut or not.
          log.debug('wasm vorbis decode failed', error);
        }
      }
    }
    // `decodeAudioData` detaches the buffer it is given in some browsers: decode a copy so the bytes stay usable.
    return context.decodeAudioData(bytes.slice().buffer);
  };
}

/** Decodes a sound file's bytes into an `AudioBuffer` at the context's sample rate. The bytes stay usable. */
export const decodeAudioBytes = createAudioDecoder();
