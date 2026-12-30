import type { ConversionOutcome, ConversionSource } from './batch.ts';
import type { PreviewInputFile } from './preview-input.ts';
import { MAX_CONVERSION_INPUT_BYTES } from './recipes.ts';

/** Runs a conversion recipe over one file's bytes and returns what it wrote. */
export interface Converter {
  convert(recipeId: string, inputExtension: string, bytes: Uint8Array): Promise<Uint8Array>;
}

/** Conversions the Container spreads over at most this many instances. */
export const CONVERTER_INSTANCES = 16;

/** Files one FFmpeg process converts: past a few, a longer batch saves little and holds more back when it fails. */
export const BATCH_SOURCES = 16;

/**
 * The bytes of the files in one batch, unless a single file is larger. The work grows with the bytes, so many short
 * keysounds leave together while a BMP of a megabyte, whose lossless WebP takes a quarter of a vCPU many seconds,
 * leaves nearly alone: a batch then ends well within `CONVERSION_TIMEOUT_MS` a file, and the progress moves as often
 * as it did with a process a file.
 */
export const BATCH_BYTES = 2 * 1024 * 1024;

/**
 * Files a job has read for conversion at once: two batches an instance, so the next batch of each is read from R2
 * while the last one converts.
 */
export const CONVERSIONS_IN_FLIGHT = CONVERTER_INSTANCES * BATCH_SOURCES * 2;

/** The bytes of those files, unless a single file is larger: the Worker holds them in memory until they convert. */
export const CONVERSION_BYTES_IN_FLIGHT = 48 * 1024 * 1024;

/** One converter instance: it converts a batch of files, each by its recipes, in one FFmpeg process. */
export interface BatchConverter {
  convertBatch(sources: readonly ConversionSource[]): Promise<ConversionOutcome[][]>;
}

/** The Durable Object namespace that holds the Container (`ConverterContainer`), as the Worker sees it. */
export interface ConverterNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): BatchConverter;
}

/**
 * The converter backed by the Container (docs/registry-spec.md section 9.1), over a few instances; the bytes travel
 * over RPC, so the Container holds no storage credentials and needs no network.
 */
export function containerConverter(namespace: ConverterNamespace): Converter {
  return batchingConverter(
    Array.from({ length: CONVERTER_INSTANCES }, (_, index) => ({
      convertBatch: (sources) => namespace.get(namespace.idFromName(`converter-${index}`)).convertBatch(sources),
    })),
  );
}

/**
 * A converter that gathers its calls into batches, one batch an instance at a time (section 5.4). A call waits for a
 * free instance; the instance then takes the calls waiting, oldest first: up to `BATCH_SOURCES` files and
 * `BATCH_BYTES`, the recipes asked of the same bytes together, so FFmpeg starts once for all of them and decodes a
 * file once for all of its recipes. Nothing waits for a batch to fill: while every instance converts, the calls
 * gather. FFmpeg refusing a file rejects that call alone, with an error that says `ffmpeg exited with`.
 */
export function batchingConverter(
  instances: readonly BatchConverter[],
  limits: {
    sources?: number;
    bytes?: number;
    /** The clock and the wait of an instance that rests, for a test to replace. */
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Converter {
  const maxSources = limits.sources ?? BATCH_SOURCES;
  const maxBytes = limits.bytes ?? BATCH_BYTES;
  const now = limits.now ?? Date.now;
  const sleep = limits.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const rests = instances.map(() => 0);
  /** When an instance was first found to have no Container, since a batch last ended. */
  let unavailableSince: number | undefined;
  interface Call {
    recipeId: string;
    inputExtension: string;
    bytes: Uint8Array;
    resolve: (output: Uint8Array) => void;
    reject: (error: unknown) => void;
  }
  let waiting: Call[] = [];
  const busy = instances.map(() => false);
  let next = 0;
  let scheduled = false;
  const run = async (slot: number, batch: { source: ConversionSource & { recipeIds: string[] }; calls: Call[] }[]) => {
    try {
      const outcomes = await instances[slot]!.convertBatch(batch.map((entry) => entry.source));
      rests[slot] = 0;
      unavailableSince = undefined;
      for (const [index, entry] of batch.entries()) {
        for (const [recipe, call] of entry.calls.entries()) {
          const outcome = outcomes[index]?.[recipe];
          if (outcome instanceof Uint8Array) call.resolve(outcome);
          else call.reject(new Error(outcome?.failed ?? 'The converter returned no result.'));
        }
      }
    } catch (error) {
      const calls = batch.flatMap((entry) => entry.calls);
      unavailableSince ??= isConverterUnavailable(error) ? now() : undefined;
      if (!isConverterUnavailable(error) || now() - unavailableSince! >= CONVERTER_WAIT_MS) {
        for (const call of calls) call.reject(error);
        return;
      }
      // The platform had no Container to give this instance yet (seen for minutes after a deployment, although the
      // Container then starts): the batch goes to the instances that have one, and this one rests, longer each
      // time, before it is asked again.
      waiting = [...calls, ...waiting];
      rests[slot] = Math.min(Math.max(rests[slot]! * 2, CONVERTER_REST_MS), CONVERTER_REST_MAX_MS);
      pump();
      await sleep(rests[slot]!);
    } finally {
      busy[slot] = false;
      pump();
    }
  };
  const pump = () => {
    scheduled = false;
    while (waiting.length > 0) {
      const free = instances.findIndex((_, index) => !busy[(next + index) % instances.length]);
      if (free < 0) return;
      const slot = (next + free) % instances.length;
      next = slot + 1;
      const batch = new Map<Uint8Array, { source: ConversionSource & { recipeIds: string[] }; calls: Call[] }>();
      const left: Call[] = [];
      let bytes = 0;
      for (const call of waiting) {
        let entry = batch.get(call.bytes);
        if (entry !== undefined && entry.source.inputExtension !== call.inputExtension) entry = undefined;
        else if (entry === undefined) {
          const fits = batch.size === 0 || (batch.size < maxSources && bytes + call.bytes.length <= maxBytes);
          if (fits) {
            entry = { source: { inputExtension: call.inputExtension, bytes: call.bytes, recipeIds: [] }, calls: [] };
            batch.set(call.bytes, entry);
            bytes += call.bytes.length;
          }
        }
        if (entry === undefined) {
          left.push(call);
          continue;
        }
        entry.source.recipeIds.push(call.recipeId);
        entry.calls.push(call);
      }
      waiting = left;
      busy[slot] = true;
      void run(slot, [...batch.values()]);
    }
  };
  return {
    convert(recipeId, inputExtension, bytes) {
      if (bytes.length > MAX_CONVERSION_INPUT_BYTES) {
        return Promise.reject(new Error(`A file over ${MAX_CONVERSION_INPUT_BYTES} bytes is not converted.`));
      }
      return new Promise((resolve, reject) => {
        waiting.push({ recipeId, inputExtension, bytes, resolve, reject });
        // After the caller's turn, so the recipes it asks of one file in a row leave together.
        if (!scheduled) {
          scheduled = true;
          queueMicrotask(pump);
        }
      });
    },
  };
}

/** How long an instance that had no Container rests before it is asked again, at first and at most. */
export const CONVERTER_REST_MS = 2000;
export const CONVERTER_REST_MAX_MS = 30_000;

/** How long the batches wait for a Container while no batch ends, before the conversion fails. */
export const CONVERTER_WAIT_MS = 3 * 60 * 1000;

/**
 * Whether a conversion failed because its instance was not ready for it: the platform had no Container to give it
 * and says to try again, its Container did not start (`CONTAINER_NOT_STARTED`), or the instance still runs the code
 * of before a deployment and does not know a recipe that the deployment added (seen a minute after one; the instances
 * are replaced within minutes).
 */
export function isConverterUnavailable(error: unknown): boolean {
  return (
    error instanceof Error &&
    /no container instance|^The Container did not start|^No such recipe: /i.test(error.message)
  );
}

/**
 * Runs tasks that each hold `weight` bytes while at most `limit` bytes are held, in the order asked; a task heavier
 * than the limit runs alone.
 */
export function byteBudget(limit: number): <T>(weight: number, task: () => Promise<T>) => Promise<T> {
  let held = 0;
  const waiting: { weight: number; start: () => void }[] = [];
  const admit = () => {
    while (waiting.length > 0 && (held === 0 || held + waiting[0]!.weight <= limit)) {
      const first = waiting.shift()!;
      held += first.weight;
      first.start();
    }
  };
  return async (weight, task) => {
    await new Promise<void>((start) => {
      waiting.push({ weight, start });
      admit();
    });
    try {
      return await task();
    } finally {
      held -= weight;
      admit();
    }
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
  /**
   * What names the conversion where the source's SHA-256 does not: a SoundFont trimmed to `soundFontNotes`, which
   * another draft may trim to other notes, or a preview, made of its sounds too. A SHA-256 itself.
   */
  conversionKey?: string;
  /**
   * The sounds a SoundFont keeps playing, each a `.bmd` sound definition (`soundFontNoteOf`): the conversion removes
   * the presets, zones and samples none of them plays. Absent to keep the font whole.
   */
  soundFontNotes?: string[];
  /**
   * What a preview is rendered from (`PREVIEW_OGG_RECIPE`): the chart, which is the source above, then every sound it
   * plays. The Container reads each from its own key.
   */
  previewFiles?: PreviewInputFile[];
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
  /** The longest pause between two calls about a running conversion, where it is not `VIDEO_POLL_MS`. */
  pollMs?: number;
}

/** The longest pause between two looks at a conversion that is still running. */
export const VIDEO_POLL_MS = 5000;

/** The pause after the first look; each later one is half as long again, up to `VIDEO_POLL_MS`. */
export const VIDEO_FIRST_POLL_MS = 1000;

/**
 * The pause before look number `look` (from 1) at a running conversion: short at first, so a video of a few seconds
 * is not waited for longer than it takes, and `longest` once the conversion is clearly a long one.
 */
export function videoPollDelayMs(look: number, longest: number = VIDEO_POLL_MS): number {
  return Math.min(longest, Math.round(VIDEO_FIRST_POLL_MS * 1.5 ** Math.max(0, look - 1)));
}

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
