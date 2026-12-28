import type { Texture } from 'pixi.js';
import { destroyTextureAndRevokeBlobURL } from '../media/textures.ts';

export { ChildPool, clearGraphics, LaggedDisposer } from '../skins/pixi-kit/pools.ts';

export function destroyUniqueTextures(textures: Iterable<Texture | undefined>, destroySource = true): number {
  const destroyed = new Set<Texture>();
  for (const texture of textures) {
    if (texture === undefined || destroyed.has(texture)) continue;
    destroyed.add(texture);
    // `destroyTextureAndRevokeBlobURL` is `texture.destroy(destroySource)` plus a revoke of any blob URL the texture
    // was decoded from. The LR2 skin asset loader stamps the URL onto the texture via `attachBlobURLToTexture`, so
    // disposing through this helper releases both the GPU resource AND the in-memory blob the URL was holding open.
    destroyTextureAndRevokeBlobURL(texture, destroySource);
  }
  return destroyed.size;
}

export interface StaggerDestroyTexturesHandle {
  count: number;
  drain: () => void;
  cancel: () => void;
}

/**
 * Drop-in {@link destroyUniqueTextures} replacement that spreads the destroy + blob-revoke calls across multiple
 * frames via the supplied scheduler (typically `Application.ticker.add` / `requestAnimationFrame`). Returns a small
 * handle with the unique texture count plus `drain()` for callers that must finish the queue synchronously before the
 * scheduler can tick again (for example when the owning Pixi Application is being destroyed).
 *
 * Why this exists: the synchronous `destroyUniqueTextures` destroys every texture in one pass, which on a scene
 * transition (gameplay → result) means several hundred `texture.destroy(true)` calls landing in the same frame.
 * Pixi's GL backend issues a `gl.deleteTexture` per call; the driver-side flush adds up to a visible 30–80 ms freeze
 * on the transition, observed as the result splash being late by one or two frames. Spreading the work over ~10
 * frames keeps each frame's destroy pass under the per-frame budget while still releasing the GPU memory within
 * 100–200 ms of dispose() returning. Mirrors the staggered teardown pattern in PixiJS's own `pixijs-performance`
 * guidance.
 *
 * The scheduler signature is the lowest-common-denominator subset of `app.ticker.add` and `requestAnimationFrame`:
 * pass a callback, get a stop function. Callers that don't have a host ticker handy can wrap `requestAnimationFrame`
 * directly. The callback is fired once per frame and receives no arguments.
 *
 * Errors thrown by `destroyTextureAndRevokeBlobURL` are swallowed so that one corrupted texture doesn't strand the
 * remaining queue; the underlying call already runs the URL revoke before the texture destroy, so a half-finished
 * destroy still releases the blob.
 */
export function staggerDestroyTextures(
  textures: Iterable<Texture | undefined>,
  scheduler: (callback: () => void) => () => void,
  options: { perFrame?: number; destroySource?: boolean } = {},
): StaggerDestroyTexturesHandle {
  const perFrame = Math.max(1, options.perFrame ?? 8);
  const destroySource = options.destroySource ?? true;
  // Flatten + dedupe up-front so the iterable can't generate fresh references between frames (a `Map.values()` view
  // of a Map that's still being mutated would otherwise give us shifting work). Filtering `undefined` here also
  // simplifies the per-frame loop.
  const queue: Texture[] = [];
  const seen = new Set<Texture>();
  for (const texture of textures) {
    if (texture === undefined || seen.has(texture)) continue;
    seen.add(texture);
    queue.push(texture);
  }
  if (queue.length === 0) {
    return { count: 0, drain: () => undefined, cancel: () => undefined };
  }
  let cursor = 0;
  let stopImpl: (() => void) | undefined;
  let stopRequested = false;
  let stopped = false;
  const stopScheduler = (): void => {
    if (stopped) return;
    if (stopImpl === undefined) {
      stopRequested = true;
      return;
    }
    stopped = true;
    stopImpl();
  };
  const destroyBatch = (): void => {
    const end = Math.min(cursor + perFrame, queue.length);
    for (let i = cursor; i < end; i += 1) {
      try {
        destroyTextureAndRevokeBlobURL(queue[i]!, destroySource);
      } catch {
        // Already destroyed / detached — keep walking the queue so a single corrupted entry doesn't strand the rest.
      }
    }
    cursor = end;
    if (cursor >= queue.length) {
      stopScheduler();
    }
  };
  stopImpl = scheduler(destroyBatch);
  if (stopRequested) {
    stopScheduler();
  }
  return {
    count: queue.length,
    drain: () => {
      while (cursor < queue.length) {
        destroyBatch();
      }
      stopScheduler();
    },
    cancel: stopScheduler,
  };
}

/** What {@link releaseTexturesOnHost} needs of a scene host: its ticker, and whether it is going. */
export interface TextureReleaseHost {
  readonly app: { readonly ticker: { add(callback: () => void): unknown; remove(callback: () => void): unknown } };
  isDisposed(): boolean;
}

/**
 * Destroys `textures` a few per frame on `host`'s ticker ({@link staggerDestroyTextures}), on a macrotask loop without
 * a host, and all at once when the host itself is going: a sync sweep over a play's textures stalls the next scene's
 * first frames on lower-end devices.
 */
export function releaseTexturesOnHost(
  host: TextureReleaseHost | undefined,
  textures: readonly (Texture | undefined)[],
): void {
  if (textures.length === 0) return;
  const ticker = host?.app.ticker;
  const cleanup = staggerDestroyTextures(
    textures,
    ticker !== undefined
      ? (callback) => {
          ticker.add(callback);
          return () => ticker.remove(callback);
        }
      : (callback) => {
          let cancelled = false;
          let timeout: ReturnType<typeof setTimeout> | undefined;
          const loop = (): void => {
            if (cancelled) return;
            callback();
            if (!cancelled) timeout = setTimeout(loop, 0);
          };
          timeout = setTimeout(loop, 0);
          return () => {
            cancelled = true;
            if (timeout !== undefined) clearTimeout(timeout);
          };
        },
  );
  if (host?.isDisposed() === true) cleanup.drain();
}
