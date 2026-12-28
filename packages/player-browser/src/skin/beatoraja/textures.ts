// PixiJS texture cache for a beatoraja skin's `source[]` bundle.
//
// IMPORTANT: the cache has no `dispose()` by design. `texture.destroy(true)` followed by a fresh decode of the
// same bytes makes PixiJS v8 hand back a half-disposed `TextureSource` (`style = null`) from its internal source
// pool, then crash inside `_createBindGroup` (WebGPU) / `applyStyleParams` (WebGL2) on the next render. The host
// memoizes the cache per entry path so we never need to destroy, and an entry whose sources change reuses the
// pictures it has decoded (`entry-assets.ts`), so each is decoded once per source id; trade-off is up to a
// few tens of MB resident per fully-previewed theme, cleared on page reload.

import { Texture } from 'pixi.js';
import {
  loadAssetBytes,
  type BeatorajaSkinSourceId,
  type BeatorajaSourceAsset,
  type BeatorajaSourceBundle,
  type BeatorajaSourceMovie,
  type BeatorajaSourcePicture,
} from '@be-music/skin-beatoraja';
import { runWithConcurrency } from '@be-music/shared-utils/core';
import { logger } from '../../logger.ts';
import { textureFromBitmap } from '../../media/bitmap-texture.ts';
import { attachBlobURLToTexture, loadImageBitmapFromBytes, loadVideoTexture } from '../../media/textures.ts';

const log = logger('beatoraja-tex');

const TEXTURE_DECODE_CONCURRENCY = 4;

export interface BeatorajaTextureCache {
  /**
   * `source[].id` → loaded Pixi Texture. Missing ids return `undefined`. Beatoraja allows both
   * numeric (`0`, `1`, …) and symbolic-string ids (`"bg"`, `"notes_src"`, …); both flavors are
   * keyed verbatim, so `cache.get(7)` and `cache.get("bg")` look up different slots.
   */
  get(sourceId: BeatorajaSkinSourceId): Texture | undefined;
  /** All loaded textures. Useful for renderer warm-up steps that need to upload everything to the GPU. */
  values(): IterableIterator<Texture>;
  /** Per-id source path (canonical case-corrected key from the file map). */
  pathOf(sourceId: BeatorajaSkinSourceId): string | undefined;
}

/**
 * Build a PixiJS texture cache from an already-resolved {@link BeatorajaSourceBundle}. Each asset's bytes are
 * decoded and uploaded to the GPU as a `Texture`. Failures (corrupt image bytes, browser-side decode error) log a
 * warning and leave the slot unset — the renderer falls back to a transparent texture.
 *
 * `decoded` holds the pictures of earlier calls by source id and file: an asset found there takes that texture, and the
 * others are added to it. One that failed is not kept, so the next call tries it again. A picture is not shared between
 * two ids, as a destination's `filter` sets how the whole texture is sampled.
 */
export async function loadBeatorajaTexturesFromBundle(
  bundle: BeatorajaSourceBundle,
  decoded: Map<string, Promise<Texture | undefined>> = new Map(),
): Promise<BeatorajaTextureCache> {
  const textures = new Map<BeatorajaSkinSourceId, Texture>();
  const paths = new Map<BeatorajaSkinSourceId, string>();

  await runWithConcurrency(bundle.assets, TEXTURE_DECODE_CONCURRENCY, async (asset) => {
    const key = JSON.stringify([asset.id, asset.path]);
    let decoding = decoded.get(key);
    if (decoding === undefined) {
      decoding = decodeSource(asset);
      decoded.set(key, decoding);
    }
    const texture = await decoding;
    if (texture === undefined) {
      decoded.delete(key);
      return;
    }
    textures.set(asset.id, texture);
    paths.set(asset.id, asset.path);
  });

  return {
    get: (sourceId) => textures.get(sourceId),
    values: () => textures.values(),
    pathOf: (sourceId) => paths.get(sourceId),
  };
}

/** The texture of a source, or `undefined` (logged) for one that cannot be decoded. */
async function decodeSource(asset: BeatorajaSourceAsset): Promise<Texture | undefined> {
  try {
    return await (asset.movie ? loadMovie(asset) : decodeAsset(asset));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.warn(`failed to decode source[${asset.id}] '${asset.path}': ${message}`);
    return undefined;
  }
}

/** A movie source, paused at its start until a screen that shows it plays it (`playBeatorajaMovies`). */
async function loadMovie({ path, file }: BeatorajaSourceMovie): Promise<Texture> {
  const source = file instanceof Blob ? file : await loadAssetBytes(file);
  const movie = source === undefined ? undefined : await loadVideoTexture(path, source);
  if (movie === undefined) throw new Error('no decoder for this video');
  attachBlobURLToTexture(movie.texture, movie.objectURL);
  return movie.texture;
}

async function decodeAsset(asset: BeatorajaSourcePicture): Promise<Texture> {
  // `.tga` and `.cim`, which beatoraja reads too, are beyond `createImageBitmap`.
  const bitmap = await loadImageBitmapFromBytes(asset.path, asset.bytes);
  if (bitmap === undefined) throw new Error('not an image Be-Music can decode');
  const texture = await textureFromBitmap(bitmap, asset.path);
  // `scaleMode = 'nearest'` is for pixel-art correctness AND has a side effect we depend on: it eagerly
  // initializes the texture's `style`, dodging a `addressModeU` null-deref the WebGL2 / WebGPU bind-group
  // setup hits if the source's first render pass arrives before any style assignment.
  texture.source.scaleMode = 'nearest';
  texture.label = asset.path;
  texture.source.label = asset.path;
  return texture;
}
