/**
 * The page's one ffmpeg.wasm instance (`@ffmpeg/ffmpeg` over the single-threaded `@ffmpeg/core`) and the queue that
 * runs its jobs one at a time: the whole-file BGA transcode (`textures.ts`) and the loudness analysis
 * (`loudness-measure.ts`) share it. The streaming BGA transcode boots cores of its own in workers (`bga-stream/`).
 */
import { logger } from '../logger.ts';
import { FFMPEG_CORE_URL, FFMPEG_WASM_URL } from './bga-stream/ffmpeg-args.ts';

const log = logger('ffmpeg');

/**
 * The `@ffmpeg/core` release the player serves at `FFMPEG_CORE_URL`: part of what a loudness measurement is cached
 * under, so a new core measures again. A test keeps it in step with the installed package.
 */
export const FFMPEG_CORE_VERSION = '0.12.10';

let ffmpegQueue: Promise<void> = Promise.resolve();

/** Runs `task` once every job queued before it has settled, so two jobs never share the instance at once. */
export async function withExclusiveFFmpeg<T>(task: () => Promise<T>): Promise<T> {
  const previous = ffmpegQueue;
  let release: () => void = () => {};
  ffmpegQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    return await task();
  } finally {
    release();
  }
}

/**
 * Lazy-loaded singleton — the `FFmpeg` class boots a Worker that downloads + instantiates the ~30 MB `@ffmpeg/core`
 * wasm. We keep the loaded instance around between calls so subsequent BGA videos transcode immediately instead of
 * paying the cold- start hit on every chart change.
 */
let cachedFFmpeg: FFmpegInstance | undefined;
let cachedFFmpegPromise: Promise<FFmpegInstance> | undefined;

export async function loadFFmpeg(): Promise<FFmpegInstance> {
  if (cachedFFmpeg) return cachedFFmpeg;
  if (cachedFFmpegPromise) return cachedFFmpegPromise;
  cachedFFmpegPromise = (async () => {
    // Lazy ESM imports keep the multi-megabyte wasm + worker bundle out of the initial page load — the user only pays
    // the download cost when they actually pick a chart with an unsupported BGA video.
    const [{ FFmpeg }, { toBlobURL }] = await Promise.all([import('@ffmpeg/ffmpeg'), import('@ffmpeg/util')]);
    // We target the ESM entry from the host's `/ffmpeg-core/` static path. @ffmpeg/ffmpeg creates its outer worker as
    // `type: "module"`, where `importScripts` is unavailable: the worker's load handler catches that and falls back to
    // `await import(coreURL)`. Dynamic-importing the UMD bundle yields `{ default: undefined }` (its IIFE assigns to a
    // module-local `var createFFmpegCore` rather than to `module.exports` in a way the dynamic import can see), which
    // trips `ERROR_IMPORT_FAILURE`. The ESM bundle exports `createFFmpegCore` as `default` properly.
    //
    // We deliberately use `@ffmpeg/core` (single-threaded) over `@ffmpeg/core-mt`. The multi-threaded core 0.12.x has a
    // long-standing wasm bug where libx264's indirect calls crash every pthread worker with `RuntimeError: function
    // signature mismatch`, after which `ffmpeg.exec()` aborts with a non-Error throw that detonates inside the core's
    // own catch with `Cannot read properties of undefined (reading 'startsWith')`. Single-threaded encoding takes ~tens
    // of seconds for a typical BMS BGA but actually completes.
    //
    // The player's Vite config installs a custom plugin (`be-music:ffmpeg-core`) that serves the ESM core
    // (`ffmpeg-core.js` / `.wasm`) at this stable URL prefix in dev and emits them as build assets in production.
    const coreURL = FFMPEG_CORE_URL;
    const wasmURL = FFMPEG_WASM_URL;
    const ffmpeg = new FFmpeg();
    // `toBlobURL` re-fetches the core JS / WASM URLs into blob URLs so the spawned module worker's `await
    // import(coreURL)` succeeds even when the page sits behind a different origin (the worker's same-origin policy
    // otherwise blocks the cross-origin file URLs Vite hands out under HMR).
    const [coreBlobURL, wasmBlobURL] = await Promise.all([
      toBlobURL(coreURL, 'text/javascript'),
      toBlobURL(wasmURL, 'application/wasm'),
    ]);
    // Surface ffmpeg's own log so we can see *what* the wasm side reports — the core's `exec()` wrapper hides errors
    // without a JS-style `.message` (it only re-throws when the message starts with `"Aborted"` and self-detonates with
    // a TypeError on `"unwind"` strings / OOMs), so the stderr log is often our only signal when something goes wrong.
    ffmpeg.on('log', ({ type, message }: { type: string; message: string }) => {
      log.debug(`ffmpeg ${type}: ${message}`);
    });
    await ffmpeg.load({ coreURL: coreBlobURL, wasmURL: wasmBlobURL });
    cachedFFmpeg = ffmpeg as FFmpegInstance;
    return cachedFFmpeg;
  })().catch((error) => {
    // Reset the promise cache on failure so a transient network blip doesn't permanently disable the fallback.
    cachedFFmpegPromise = undefined;
    throw error;
  });
  return cachedFFmpegPromise;
}

export interface FFmpegInstance {
  writeFile(path: string, data: Uint8Array): Promise<boolean>;
  readFile(path: string): Promise<Uint8Array | string>;
  /** Runs ffmpeg; `timeout` (ms) aborts a run that takes longer, which then reports a non-zero code. */
  exec(args: string[], timeout?: number): Promise<number>;
  deleteFile(path: string): Promise<boolean>;
  /**
   * `@ffmpeg/ffmpeg` exposes an EventEmitter-style `on` / `off` for the underlying worker's `log` events. The WebCodecs
   * encode path uses this to capture stderr lines mid-decode (input geometry, frame rate) without displacing the
   * diagnostic listener `loadFFmpeg` already attaches.
   */
  on(event: 'log', listener: (event: { type: string; message: string }) => void): void;
  off(event: 'log', listener: (event: { type: string; message: string }) => void): void;
  on(event: 'progress', listener: (event: { progress: number; time: number }) => void): void;
  off(event: 'progress', listener: (event: { progress: number; time: number }) => void): void;
}
