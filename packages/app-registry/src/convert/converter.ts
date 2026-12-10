import { MAX_CONVERSION_INPUT_BYTES } from './recipes.ts';

/** Runs a conversion recipe over one file's bytes and returns what it wrote. */
export interface Converter {
  convert(recipeId: string, inputExtension: string, bytes: Uint8Array): Promise<Uint8Array>;
}

/** Conversions the Container spreads over at most this many instances. */
export const CONVERTER_INSTANCES = 4;

/**
 * Conversions a job keeps in flight: two an instance, so one converts while the job reads the next file's source
 * from R2 and stores the last one's result. Each call converts in a directory of its own, so the two never meet.
 */
export const CONVERSIONS_IN_FLIGHT = CONVERTER_INSTANCES * 2;

/** The Durable Object namespace that holds the Container (`ConverterContainer`), as the Worker sees it. */
export interface ConverterNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): Converter;
}

/**
 * The converter backed by the Container (docs/registry-spec.md section 9.1). Each call goes to one of a few
 * instances in turn; the bytes travel over RPC, so the Container holds no storage credentials and needs no network.
 */
export function containerConverter(namespace: ConverterNamespace): Converter {
  let next = 0;
  return {
    convert(recipeId, inputExtension, bytes) {
      if (bytes.length > MAX_CONVERSION_INPUT_BYTES) {
        return Promise.reject(new Error(`A file over ${MAX_CONVERSION_INPUT_BYTES} bytes is not converted.`));
      }
      const name = `converter-${next % CONVERTER_INSTANCES}`;
      next += 1;
      return namespace.get(namespace.idFromName(name)).convert(recipeId, inputExtension, bytes);
    },
  };
}

/** Where the conversion of one video stands. */
export type VideoConversion =
  /** `fraction` is how much of the video is converted, from 0 to 1; absent when the Container cannot tell. */
  | { state: 'running'; fraction?: number }
  /** Converted and stored as the blob `outputKeyPrefix` + its SHA-256. */
  | { state: 'done'; sha256: string; size: number }
  /** FFmpeg refused the file or ran out of time; `reason` is the end of its output. */
  | { state: 'failed'; reason: string };

export interface VideoConversionRequest {
  recipeId: string;
  inputExtension: string;
  /** The source blob: its SHA-256 names the conversion, its key is where the Container reads it from. */
  sourceSha256: string;
  sourceKey: string;
  /** A finished video is stored under this prefix followed by its own SHA-256. */
  outputKeyPrefix: string;
}

/** A video to measure: its blob, and the extension FFmpeg reads it by. */
export interface VideoProbeRequest {
  inputExtension: string;
  sourceSha256: string;
  sourceKey: string;
}

/** The frame size of a video's first video stream, in pixels. */
export interface VideoSize {
  width: number;
  height: number;
}

/**
 * Converts a video in the video Container. A conversion takes minutes, so a call only moves it on: the first one
 * sends the source and starts FFmpeg, the later ones look whether it ended, and the one that finds it ended stores
 * the result. Calling again with the same request is always safe.
 */
export interface VideoConverter {
  advance(request: VideoConversionRequest): Promise<VideoConversion>;
  /** The frame size of a video, which FFmpeg reads as it opens it; undefined when it cannot tell. */
  probe(request: VideoProbeRequest): Promise<VideoSize | undefined>;
  /** The pause between two calls about a running conversion, where it is not `VIDEO_POLL_MS`. */
  pollMs?: number;
}

/** The pause between two looks at a conversion that is still running. */
export const VIDEO_POLL_MS = 5000;

/** Videos convert on at most this many instances at once, one video each. */
export const VIDEO_CONVERTER_INSTANCES = 2;

/** The Durable Object namespace that holds the video Container (`VideoConverterContainer`). */
export interface VideoConverterNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): Pick<VideoConverter, 'advance' | 'probe'>;
}

/**
 * The video converter backed by its Container. A source always goes to the same instance (picked by its hash), so
 * every call about it finds the conversion the first one started; a measurement goes there too.
 */
export function containerVideoConverter(namespace: VideoConverterNamespace): VideoConverter {
  const instance = (sourceSha256: string) => {
    const slot = Number.parseInt(sourceSha256.slice(0, 8), 16) % VIDEO_CONVERTER_INSTANCES;
    return namespace.get(namespace.idFromName(`video-converter-${slot}`));
  };
  return {
    advance: (request) => instance(request.sourceSha256).advance(request),
    probe: (request) => instance(request.sourceSha256).probe(request),
  };
}
