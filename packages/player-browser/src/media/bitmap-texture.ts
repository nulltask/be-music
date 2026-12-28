import { ImageSource, Texture } from 'pixi.js';
import { logger } from '../logger.ts';

const log = logger('texture');

/**
 * The longest side uploaded to the GPU. Adapters typically max out at 16384 px; the lower bound spares asking what the
 * device granted. Skins do pass it: a sheet of animation cells side by side can be 25842 px wide.
 */
export const MAX_TEXTURE_DIMENSION_PX = 16000;

/** The size a bitmap is uploaded at, and the pixels it keeps for each of its own; `undefined` when it fits as it is. */
export function fitTextureSize(
  width: number,
  height: number,
  max = MAX_TEXTURE_DIMENSION_PX,
): { width: number; height: number; resolution: number } | undefined {
  const longest = Math.max(width, height);
  if (longest <= max) return undefined;
  const resolution = max / longest;
  return {
    width: Math.max(1, Math.round(width * resolution)),
    height: Math.max(1, Math.round(height * resolution)),
    resolution,
  };
}

/**
 * A texture of a decoded bitmap, which it takes over: destroying the texture's source closes the bitmap. A bitmap too
 * large for the GPU is drawn smaller, and the texture's `resolution` keeps its size in the bitmap's own pixels: a skin
 * crops its cells by those.
 */
export async function textureFromBitmap(bitmap: ImageBitmap, label: string): Promise<Texture> {
  try {
    const fit = fitTextureSize(bitmap.width, bitmap.height);
    if (fit === undefined) return closeWithSource(Texture.from(bitmap), bitmap);
    log.warn(
      `'${label}' is ${bitmap.width}×${bitmap.height}, too large for the GPU: drawn at ${fit.width}×${fit.height}`,
    );
    const resource = await createImageBitmap(bitmap, {
      resizeWidth: fit.width,
      resizeHeight: fit.height,
      resizeQuality: 'high',
    });
    bitmap.close();
    return closeWithSource(
      new Texture({ source: new ImageSource({ resource, resolution: fit.resolution }) }),
      resource,
    );
  } catch (error) {
    bitmap.close();
    throw error;
  }
}

/**
 * Closes `bitmap` as `texture`'s source is destroyed. Pixi only lets go of it, and its pixels, over a gigabyte for the
 * sheets of an HD skin, then wait for a garbage collection, which can pause a later screen for tens of milliseconds.
 * The bitmap stays open until then, as Pixi uploads it again after it has dropped an unused texture from the GPU.
 */
function closeWithSource(texture: Texture, bitmap: ImageBitmap): Texture {
  texture.source.once('destroy', () => bitmap.close());
  return texture;
}
