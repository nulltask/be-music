/** Most texels per design pixel text rasterizes at, whatever the display. */
const MAX_TEXT_RESOLUTION = 8;

let current = 1;

/**
 * Sets the density Pixi-kit text rasterizes at: the surface's canvas pixels per design pixel, so one glyph texel lands
 * on one screen pixel. The Pixi skin adapter calls it before each frame.
 */
export function setTextResolution(pixelRatio: number): void {
  current = Number.isFinite(pixelRatio) && pixelRatio > 0 ? Math.min(MAX_TEXT_RESOLUTION, pixelRatio) : 1;
}

/** Density text should rasterize at this frame (see {@link setTextResolution}). */
export function textResolution(): number {
  return current;
}

/**
 * `size`, a length in design pixels, widened to one device pixel when the stage is drawn so small that it would fall
 * under one. A size under a design pixel is returned as it is: a bar that has barely begun to grow, or a streak drawn
 * faint on purpose.
 */
export function visibleThickness(size: number): number {
  return size >= 1 ? Math.max(size, 1 / current) : size;
}
