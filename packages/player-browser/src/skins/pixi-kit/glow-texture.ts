import { Texture } from 'pixi.js';

/** Side (px) of {@link glowTexture}, for a sprite sized by its scale. */
export const GLOW_SIZE = 64;
let texture: Texture | undefined;

/**
 * Soft radial glow sprite (white core falling off to transparent), generated once on a 2D canvas and tinted per use.
 * Falls back to Pixi's 1x1 white texture where no DOM canvas exists (headless benchmarks).
 */
export function glowTexture(): Texture {
  if (texture) return texture;
  if (typeof document === 'undefined') return Texture.WHITE;
  const canvas = document.createElement('canvas');
  canvas.width = GLOW_SIZE;
  canvas.height = GLOW_SIZE;
  const context = canvas.getContext('2d');
  if (!context) return Texture.WHITE;
  const gradient = context.createRadialGradient(
    GLOW_SIZE / 2,
    GLOW_SIZE / 2,
    0,
    GLOW_SIZE / 2,
    GLOW_SIZE / 2,
    GLOW_SIZE / 2,
  );
  // A hot, wide core so small sprites still read as sparks, falling off into a soft halo.
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.24, 'rgba(255,255,255,0.95)');
  gradient.addColorStop(0.42, 'rgba(255,255,255,0.5)');
  gradient.addColorStop(0.7, 'rgba(255,255,255,0.12)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, GLOW_SIZE, GLOW_SIZE);
  texture = Texture.from(canvas);
  return texture;
}
