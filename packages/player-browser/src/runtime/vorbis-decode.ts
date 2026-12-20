/**
 * Ogg Vorbis decoded by libvorbis (WebAssembly) instead of the browser, for the browsers whose own decoder cuts the
 * start of a sound (`decodesOggVorbisFromStart`). It runs as the `decode-vorbis` compute task, and loads the decoder
 * only when a sound first needs it.
 */

export interface DecodeVorbisTaskInput {
  bytes: Uint8Array;
}
export interface DecodedVorbis {
  /** One array per channel, at `sampleRate` (the stream's own rate). */
  channels: Float32Array[];
  sampleRate: number;
}

/** Whether `bytes` start an Ogg stream whose first packet is a Vorbis identification header. */
export function isOggVorbis(bytes: Uint8Array): boolean {
  if (bytes.length < 35) return false;
  // "OggS", then the first page's only packet at byte 28: packet type 1 and "vorbis".
  const ascii = (offset: number, text: string): boolean =>
    Array.from(text).every((character, index) => bytes[offset + index] === character.charCodeAt(0));
  return ascii(0, 'OggS') && bytes[28] === 1 && ascii(29, 'vorbis');
}

interface VorbisDecoder {
  ready: Promise<void>;
  reset(): Promise<void>;
  decodeFile(bytes: Uint8Array): Promise<{ channelData: Float32Array[]; samplesDecoded: number; sampleRate: number }>;
}
let decoder: Promise<VorbisDecoder> | undefined;
/** One decoder holds one stream at a time: decodes on the same thread queue behind each other. */
let queue: Promise<unknown> = Promise.resolve();

async function loadDecoder(): Promise<VorbisDecoder> {
  const { OggVorbisDecoder } = await import('@wasm-audio-decoders/ogg-vorbis');
  const created = new OggVorbisDecoder();
  await created.ready;
  return created;
}

/** Decodes a whole Ogg Vorbis file. Rejects when it holds no audio. */
export function decodeVorbisTask(input: DecodeVorbisTaskInput): Promise<DecodedVorbis> {
  const run = async (): Promise<DecodedVorbis> => {
    decoder ??= loadDecoder();
    let instance: VorbisDecoder;
    try {
      instance = await decoder;
    } catch (error) {
      // A failed load is tried again by the next sound.
      decoder = undefined;
      throw error;
    }
    await instance.reset();
    const decoded = await instance.decodeFile(input.bytes);
    if (decoded.samplesDecoded <= 0 || decoded.channelData.length === 0) throw new Error('Ogg Vorbis held no audio');
    return {
      channels: decoded.channelData.map((channel) => channel.slice(0, decoded.samplesDecoded)),
      sampleRate: decoded.sampleRate,
    };
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}
