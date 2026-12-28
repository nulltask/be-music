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
 * A texture of a decoded bitmap, which it takes over. A bitmap too large for the GPU is drawn smaller, and the
 * texture's `resolution` keeps its size in the bitmap's own pixels: a skin crops its cells by those.
 */
export async function textureFromBitmap(bitmap: ImageBitmap, label: string): Promise<Texture> {
  try {
    const fit = fitTextureSize(bitmap.width, bitmap.height);
    if (fit === undefined) return Texture.from(bitmap);
    log.warn(
      `'${label}' is ${bitmap.width}×${bitmap.height}, too large for the GPU: drawn at ${fit.width}×${fit.height}`,
    );
    const resource = await createImageBitmap(bitmap, {
      resizeWidth: fit.width,
      resizeHeight: fit.height,
      resizeQuality: 'high',
    });
    bitmap.close();
    return new Texture({ source: new ImageSource({ resource, resolution: fit.resolution }) });
  } catch (error) {
    bitmap.close();
    throw error;
  }
}
