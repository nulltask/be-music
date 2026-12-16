import { Texture } from 'pixi.js';

/** Inverts the colour of RGBA pixels in place, keeping their alpha. */
export function invertRGBAPixels(pixels: Uint8ClampedArray): void {
  for (let index = 0; index + 3 < pixels.length; index += 4) {
    pixels[index] = 255 - pixels[index]!;
    pixels[index + 1] = 255 - pixels[index + 1]!;
    pixels[index + 2] = 255 - pixels[index + 2]!;
  }
}

const INVERTED = new WeakMap<Texture, Texture | null>();

/**
 * The texture with its colours inverted, made once per texture: KaleidBeat draws a potion with the mine image
 * inverted when the skin has no potion image. `undefined` while the texture's image cannot be read back (not loaded
 * yet, or a runtime without `OffscreenCanvas`).
 */
export function resolveInvertedTexture(texture: Texture | undefined): Texture | undefined {
  if (texture === undefined) return undefined;
  const cached = INVERTED.get(texture);
  if (cached !== undefined) return cached ?? undefined;
  const inverted = createInvertedTexture(texture);
  INVERTED.set(texture, inverted ?? null);
  return inverted;
}

function createInvertedTexture(texture: Texture): Texture | undefined {
  const source = texture.source;
  const resource = source.resource as CanvasImageSource | undefined;
  const width = source.pixelWidth;
  const height = source.pixelHeight;
  if (resource === undefined || width <= 0 || height <= 0 || typeof OffscreenCanvas === 'undefined') return undefined;
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  try {
    context.drawImage(resource, 0, 0, width, height);
  } catch {
    return undefined;
  }
  const image = context.getImageData(0, 0, width, height);
  invertRGBAPixels(image.data);
  context.putImageData(image, 0, 0);
  const inverted = Texture.from(canvas as unknown as HTMLCanvasElement);
  inverted.source.scaleMode = source.scaleMode;
  return inverted;
}
