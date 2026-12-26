import { ImageSource, Texture, type TextureSource } from 'pixi.js';

const SMOOTH_SOURCES = new WeakMap<TextureSource, TextureSource>();
const SMOOTH_TEXTURES = new WeakMap<Texture, Texture>();

/**
 * `texture` sampled bilinearly. Pixi keeps the scale mode on the source, so an image gets a second source over the same
 * pixels, made once and freed with the first; Pixi uploads each when something first draws from it. Any other source (a
 * video) turns smooth itself, as a second one would decode or upload every frame twice.
 */
export function resolveSmoothTexture(texture: Texture): Texture {
  const { source } = texture;
  if (source.scaleMode === 'linear' || (source.pixelWidth <= 1 && source.pixelHeight <= 1)) return texture;
  if (!(source instanceof ImageSource)) {
    setTextureSmoothing(texture, true);
    return texture;
  }
  const cached = SMOOTH_TEXTURES.get(texture);
  if (cached !== undefined) return cached;
  const smooth = new Texture({ source: smoothSourceOf(source), frame: texture.frame.clone() });
  SMOOTH_TEXTURES.set(texture, smooth);
  return smooth;
}

/** Samples every view of `texture`'s source bilinearly, or by the nearest pixel. */
export function setTextureSmoothing(texture: Texture, smooth: boolean): void {
  const { source } = texture;
  const scaleMode = smooth ? 'linear' : 'nearest';
  if (source.scaleMode === scaleMode) return;
  source.scaleMode = scaleMode;
  source.style.update();
}

function smoothSourceOf(source: ImageSource): TextureSource {
  const cached = SMOOTH_SOURCES.get(source);
  if (cached !== undefined) return cached;
  const smooth = new ImageSource({
    resource: source.resource,
    resolution: source.resolution,
    alphaMode: source.alphaMode,
    scaleMode: 'linear',
    label: source.label,
  });
  source.once('destroy', () => smooth.destroy());
  SMOOTH_SOURCES.set(source, smooth);
  return smooth;
}
