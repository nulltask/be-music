import { Texture, type TextureSource } from 'pixi.js';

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

const INVERTED_SOURCES = new WeakMap<TextureSource, Texture | null>();
const INVERTED_CROPS = new WeakMap<Texture, Texture>();

/**
 * {@link resolveInvertedTexture} for a view into a sheet: the same frame of the inverted sheet, which every view into
 * it shares.
 */
export function resolveInvertedCrop(texture: Texture): Texture | undefined {
  const cached = INVERTED_CROPS.get(texture);
  if (cached !== undefined) return cached;
  let sheet = INVERTED_SOURCES.get(texture.source);
  if (sheet === undefined) {
    sheet = createInvertedTexture(texture) ?? null;
    INVERTED_SOURCES.set(texture.source, sheet);
  }
  if (sheet === null) return undefined;
  const crop = new Texture({ source: sheet.source, frame: texture.frame.clone() });
  INVERTED_CROPS.set(texture, crop);
  return crop;
}

/** The inverted copy of the whole image a texture is on. It lives as long as that image: destroying one frees both. */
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
  // Pixi's global cache would keep the copy for as long as the page is open.
  const inverted = Texture.from(canvas as unknown as HTMLCanvasElement, true);
  inverted.source.scaleMode = source.scaleMode;
  source.once('destroy', () => inverted.destroy(true));
  return inverted;
}
