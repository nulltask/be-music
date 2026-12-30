import { OggVorbisDecoder } from '@wasm-audio-decoders/ogg-vorbis';
import { clampSignedUnit, extname, isAbortError, throwIfAborted } from '@be-music/shared-utils/core';
import { MPEGDecoder } from 'mpg123-decoder';
import { OggOpusDecoder } from 'ogg-opus-decoder';

export interface DecodedAudio {
  sampleRate: number;
  left: Float32Array;
  right?: Float32Array;
}

interface DecoderOutput {
  sampleRate: number;
  channelData?: readonly Float32Array[];
}

interface ManagedDecoder {
  ready: Promise<unknown>;
  free(): void;
}

const MPG123_SUPPRESSED_LOG_PATTERNS = [
  /\bcoreaudio\.c:\d+\]\s*warning:\s*didn't have any audio data in callback \(buffer underflow\)/i,
];

export function createFallbackTone(
  sampleKey: string,
  sampleRate: number,
  seconds: number,
): {
  left: Float32Array;
  right: Float32Array;
} {
  const frameLength = Math.max(1, Math.round(sampleRate * seconds));
  const left = new Float32Array(frameLength);
  const right = new Float32Array(frameLength);
  const seed = Number.parseInt(sampleKey, 36);
  const frequency = 220 + ((Number.isFinite(seed) ? seed : 1) % 36) * 18;

  for (let index = 0; index < frameLength; index += 1) {
    const envelope = Math.max(0, 1 - index / frameLength);
    const value = Math.sin((2 * Math.PI * frequency * index) / sampleRate) * envelope * 0.3;
    left[index] = value;
    right[index] = value;
  }

  return { left, right };
}

export async function decodeAudioSample(
  buffer: Uint8Array,
  pathHint?: string,
  signal?: AbortSignal,
): Promise<DecodedAudio> {
  throwIfAborted(signal);
  if (isWAVBuffer(buffer)) {
    return decodeWAV(buffer, signal);
  }
  if (isMp3Buffer(buffer)) {
    return decodeMp3(buffer, signal);
  }
  if (isOggBuffer(buffer)) {
    return decodeOggLike(buffer, signal);
  }

  const extension = pathHint ? extname(pathHint).toLowerCase() : '';
  const extensionDecoded = decodeAudioSampleByExtension(buffer, extension, signal);
  if (extensionDecoded) {
    return extensionDecoded;
  }

  try {
    return decodeWAV(buffer, signal);
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    try {
      return await decodeMp3(buffer, signal);
    } catch (nestedError) {
      if (isAbortError(nestedError)) {
        throw nestedError;
      }
      return decodeOggLike(buffer, signal);
    }
  }
}

function decodeAudioSampleByExtension(
  buffer: Uint8Array,
  extension: string,
  signal?: AbortSignal,
): Promise<DecodedAudio> | DecodedAudio | undefined {
  if (extension === '.ogg' || extension === '.oga' || extension === '.opus') {
    return decodeOggLike(buffer, signal);
  }
  if (extension === '.mp3') {
    return decodeMp3(buffer, signal);
  }
  if (extension === '.wav') {
    return decodeWAV(buffer, signal);
  }
  return undefined;
}

export function resampleLinear(
  input: Float32Array,
  inputRate: number,
  outputRate: number,
  signal?: AbortSignal,
): Float32Array {
  // A sound without a single frame has nothing to interpolate between: it stays empty at any rate.
  if (inputRate === outputRate || input.length === 0) {
    return input;
  }

  const outputLength = Math.max(1, Math.round((input.length * outputRate) / inputRate));
  const output = new Float32Array(outputLength);
  const ratio = inputRate / outputRate;

  for (let index = 0; index < outputLength; index += 1) {
    if ((index & 0x7ff) === 0) {
      throwIfAborted(signal);
    }
    const source = index * ratio;
    const left = Math.floor(source);
    const right = Math.min(left + 1, input.length - 1);
    const fraction = source - left;
    output[index] = input[left] * (1 - fraction) + input[right] * fraction;
  }

  return output;
}

async function decodeOggLike(buffer: Uint8Array, signal?: AbortSignal): Promise<DecodedAudio> {
  throwIfAborted(signal);
  if (isOggOpusBuffer(buffer)) {
    return decodeOggOpus(buffer, signal);
  }

  try {
    return await decodeOggVorbis(buffer, signal);
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    return decodeOggOpus(buffer, signal);
  }
}

function decodeWAV(buffer: Uint8Array, signal?: AbortSignal): DecodedAudio {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  if (readASCII(view, 0, 4) !== 'RIFF' || readASCII(view, 8, 4) !== 'WAVE') {
    throw new Error('Unsupported file format. Only RIFF/WAVE is supported for samples.');
  }

  let offset = 12;
  let format:
    | {
        audioFormat: number;
        channels: number;
        sampleRate: number;
        blockAlign: number;
        bitsPerSample: number;
      }
    | undefined;
  let pcmOffset = -1;
  let pcmSize = 0;

  while (offset + 8 <= view.byteLength) {
    throwIfAborted(signal);
    const id = readASCII(view, offset, 4);
    const size = view.getUint32(offset + 4, true);
    const bodyOffset = offset + 8;

    if (id === 'fmt ') {
      format = {
        audioFormat: readWAVFormatCode(view, bodyOffset, size),
        channels: view.getUint16(bodyOffset + 2, true),
        sampleRate: view.getUint32(bodyOffset + 4, true),
        blockAlign: view.getUint16(bodyOffset + 12, true),
        bitsPerSample: view.getUint16(bodyOffset + 14, true),
      };
    }

    if (id === 'data') {
      pcmOffset = bodyOffset;
      // A file cut short, or written to a pipe with a size of 0xFFFFFFFF, declares more than it holds: play what is there.
      pcmSize = Math.min(size, view.byteLength - bodyOffset);
    }

    offset = bodyOffset + size + (size % 2);
  }

  if (!format || pcmOffset < 0 || pcmSize <= 0) {
    throw new Error('Invalid WAV file. Missing fmt/data chunks.');
  }

  const frameCount = Math.floor(pcmSize / format.blockAlign);
  const channels = Math.max(1, format.channels);
  const channelBuffers = Array.from({ length: channels }, () => new Float32Array(frameCount));

  for (let frame = 0; frame < frameCount; frame += 1) {
    if ((frame & 0x7ff) === 0) {
      throwIfAborted(signal);
    }
    for (let channel = 0; channel < channels; channel += 1) {
      const sampleOffset = pcmOffset + frame * format.blockAlign + channel * (format.bitsPerSample / 8);
      channelBuffers[channel][frame] = decodeSample(view, sampleOffset, format.audioFormat, format.bitsPerSample);
    }
  }

  return {
    sampleRate: format.sampleRate,
    left: channelBuffers[0],
    right: channelBuffers[1],
  };
}

const WAVE_FORMAT_EXTENSIBLE = 0xfffe;
/** What follows the format code in a `SubFormat` GUID that stands for one: `0000xxxx-0000-0010-8000-00aa00389b71`. */
const WAVE_SUB_FORMAT_SUFFIX = [0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0xaa, 0, 0x38, 0x9b, 0x71] as const;

/** The format code of a `fmt ` chunk; a `WAVE_FORMAT_EXTENSIBLE` chunk names its own in `SubFormat`. */
function readWAVFormatCode(view: DataView, bodyOffset: number, size: number): number {
  const code = view.getUint16(bodyOffset, true);
  if (code !== WAVE_FORMAT_EXTENSIBLE || size < 40 || bodyOffset + 40 > view.byteLength) {
    return code;
  }
  const namesCode = WAVE_SUB_FORMAT_SUFFIX.every((byte, index) => view.getUint8(bodyOffset + 26 + index) === byte);
  return namesCode ? view.getUint16(bodyOffset + 24, true) : code;
}

async function decodeOggVorbis(buffer: Uint8Array, signal?: AbortSignal): Promise<DecodedAudio> {
  return decodeWithManagedDecoder(
    () => new OggVorbisDecoder(),
    (decoder, input) => decoder.decodeFile(input),
    buffer,
    signal,
    'OGG',
  );
}

async function decodeMp3(buffer: Uint8Array, signal?: AbortSignal): Promise<DecodedAudio> {
  return withSuppressedMpg123Warnings(async () => {
    return decodeWithManagedDecoder(
      () => new MPEGDecoder(),
      (decoder, input) => decoder.decode(input),
      buffer,
      signal,
      'MP3',
    );
  });
}

async function decodeOggOpus(buffer: Uint8Array, signal?: AbortSignal): Promise<DecodedAudio> {
  return decodeWithManagedDecoder(
    () => new OggOpusDecoder(),
    (decoder, input) => decoder.decodeFile(input),
    buffer,
    signal,
    'Opus',
  );
}

async function decodeWithManagedDecoder<TDecoded extends DecoderOutput, TDecoder extends ManagedDecoder>(
  createDecoder: () => TDecoder,
  decode: (decoder: TDecoder, input: Uint8Array) => Promise<TDecoded> | TDecoded,
  buffer: Uint8Array,
  signal: AbortSignal | undefined,
  formatLabel: string,
): Promise<DecodedAudio> {
  throwIfAborted(signal);
  const decoder = createDecoder();
  await decoder.ready;
  throwIfAborted(signal);
  try {
    throwIfAborted(signal);
    const decoded = await decode(decoder, createDecoderInput(buffer));
    throwIfAborted(signal);
    return createDecodedAudioResult(decoded, formatLabel);
  } finally {
    decoder.free();
  }
}

function createDecoderInput(buffer: Uint8Array): Uint8Array {
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

function createDecodedAudioResult(decoded: DecoderOutput, formatLabel: string): DecodedAudio {
  const channels = decoded.channelData ?? [];
  // These decoders answer a file that is not theirs, or that is damaged from the start, with no frames and no error.
  if (channels.length === 0 || channels[0].length === 0) {
    throw new Error(`Failed to decode ${formatLabel} file: no audio.`);
  }
  return {
    sampleRate: decoded.sampleRate,
    left: channels[0],
    right: channels[1],
  };
}

function decodeSample(view: DataView, offset: number, audioFormat: number, bitsPerSample: number): number {
  if (audioFormat === 3 && bitsPerSample === 32) {
    return clampSignedUnit(view.getFloat32(offset, true));
  }

  if (audioFormat !== 1) {
    throw new Error(`Unsupported WAV encoding format: ${audioFormat}`);
  }

  switch (bitsPerSample) {
    case 8:
      return (view.getUint8(offset) - 128) / 128;
    case 16:
      return view.getInt16(offset, true) / 32768;
    case 24: {
      const byte0 = view.getUint8(offset);
      const byte1 = view.getUint8(offset + 1);
      const byte2 = view.getUint8(offset + 2);
      let sample = byte0 | (byte1 << 8) | (byte2 << 16);
      if (sample & 0x800000) {
        sample |= ~0xffffff;
      }
      return sample / 8388608;
    }
    case 32:
      return view.getInt32(offset, true) / 2147483648;
    default:
      throw new Error(`Unsupported PCM bit depth: ${bitsPerSample}`);
  }
}

function isWAVBuffer(buffer: Uint8Array): boolean {
  if (buffer.byteLength < 12) {
    return false;
  }
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  return readASCII(view, 0, 4) === 'RIFF' && readASCII(view, 8, 4) === 'WAVE';
}

function isOggBuffer(buffer: Uint8Array): boolean {
  if (buffer.byteLength < 4) {
    return false;
  }
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  return readASCII(view, 0, 4) === 'OggS';
}

function isOggOpusBuffer(buffer: Uint8Array): boolean {
  if (buffer.byteLength < 32) {
    return false;
  }
  return includesASCII(buffer, 'OpusHead');
}

function isMp3Buffer(buffer: Uint8Array): boolean {
  if (buffer.byteLength >= 3) {
    const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    if (readASCII(view, 0, 3) === 'ID3') {
      return true;
    }
  }
  if (buffer.byteLength < 2) {
    return false;
  }
  const header0 = buffer[0];
  const header1 = buffer[1];
  return header0 === 0xff && (header1 & 0xe0) === 0xe0;
}

function readASCII(view: DataView, offset: number, length: number): string {
  let result = '';
  for (let index = 0; index < length; index += 1) {
    result += String.fromCharCode(view.getUint8(offset + index));
  }
  return result;
}

function includesASCII(buffer: Uint8Array, needle: string): boolean {
  const needleLength = needle.length;
  if (needleLength === 0) {
    return true;
  }
  const maxStart = buffer.byteLength - needleLength;
  for (let start = 0; start <= maxStart; start += 1) {
    let matches = true;
    for (let index = 0; index < needleLength; index += 1) {
      if (buffer[start + index] !== (needle.charCodeAt(index) & 0xff)) {
        matches = false;
        break;
      }
    }
    if (matches) {
      return true;
    }
  }
  return false;
}

function decodeUTF8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

async function withSuppressedMpg123Warnings<T>(fn: () => Promise<T>): Promise<T> {
  const originalConsoleError = console.error;
  const originalStderrWrite = process.stderr.write.bind(process.stderr);
  console.error = (...args: unknown[]) => {
    const message = args.map((value) => String(value)).join(' ');
    if (MPG123_SUPPRESSED_LOG_PATTERNS.some((pattern) => pattern.test(message))) {
      return;
    }
    originalConsoleError(...args);
  };
  process.stderr.write = ((
    chunk: string | Uint8Array,
    encoding?: BufferEncoding | ((error?: Error | null) => void),
    callback?: (error?: Error | null) => void,
  ): boolean => {
    const message = typeof chunk === 'string' ? chunk : decodeUTF8(chunk);
    if (MPG123_SUPPRESSED_LOG_PATTERNS.some((pattern) => pattern.test(message))) {
      if (typeof encoding === 'function') {
        encoding();
      }
      callback?.();
      return true;
    }
    if (typeof encoding === 'function') {
      return originalStderrWrite(chunk, encoding);
    }
    return originalStderrWrite(chunk, encoding, callback);
  }) as typeof process.stderr.write;

  try {
    return await fn();
  } finally {
    console.error = originalConsoleError;
    process.stderr.write = originalStderrWrite;
  }
}
