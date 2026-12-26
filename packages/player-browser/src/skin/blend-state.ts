/**
 * Framebuffer blend states of the skin families' own blend codes, for the ones Pixi has no mode for. The host registers
 * them as Pixi blend modes on both renderers (`host/skin-blend-modes.ts`).
 *
 * Pixi hands the GPU premultiplied colour, and the skin canvas is transparent and laid over the page, so each state is
 * a reference's equation adapted to both: see `beatoraja/blend.ts` and `lr2/blend.ts`.
 */

/** A blend factor, named as WebGPU names them; each GL constant of the same meaning is picked from it. */
export type SkinBlendFactor = 'zero' | 'one' | 'src' | 'dst' | 'one-minus-dst' | 'one-minus-src-alpha';

/** How the two terms combine, named as WebGPU names them. */
export type SkinBlendOperation = 'add' | 'subtract' | 'reverse-subtract';

/** A blend state: the `(source, destination)` factors for the colour channels and for alpha. */
export interface SkinBlendState {
  readonly color: readonly [src: SkinBlendFactor, dst: SkinBlendFactor];
  /** How the colour's terms combine; `add` when absent. Alpha always adds. */
  readonly colorOperation?: SkinBlendOperation;
  readonly alpha: readonly [src: SkinBlendFactor, dst: SkinBlendFactor];
}

/**
 * The normal blend's coverage for premultiplied colour, which every state writes as its alpha: an opaque destination
 * stays opaque, where a reference's own alpha could punch a hole through the canvas.
 */
export const COVERAGE_ALPHA = ['one', 'one-minus-src-alpha'] as const;

/** An RGBA colour, each channel 0..1. */
export type BlendColor = readonly [r: number, g: number, b: number, a: number];

/**
 * The colour a framebuffer holds after the GPU blends premultiplied `src` onto `dst` with `state`, channel by channel,
 * as GL and WebGPU compute it into an 8-bit target (clamped to 0..1).
 */
export function blendSkinState(state: SkinBlendState, src: BlendColor, dst: BlendColor): BlendColor {
  const channel = (index: number) => {
    const [srcFactor, dstFactor] = index === 3 ? state.alpha : state.color;
    const operation = index === 3 ? 'add' : (state.colorOperation ?? 'add');
    const srcTerm = src[index]! * factorValue(srcFactor, src, dst, index);
    const dstTerm = dst[index]! * factorValue(dstFactor, src, dst, index);
    const value =
      operation === 'add' ? srcTerm + dstTerm : operation === 'subtract' ? srcTerm - dstTerm : dstTerm - srcTerm;
    return Math.max(0, Math.min(1, value));
  };
  return [channel(0), channel(1), channel(2), channel(3)];
}

/** `color` premultiplied by its alpha, as Pixi hands a texel to the GPU. */
export function premultiplyBlendColor(color: BlendColor): BlendColor {
  const [r, g, b, a] = color;
  return [r * a, g * a, b * a, a];
}

function factorValue(factor: SkinBlendFactor, src: BlendColor, dst: BlendColor, index: number): number {
  switch (factor) {
    case 'zero':
      return 0;
    case 'one':
      return 1;
    case 'src':
      return src[index]!;
    case 'dst':
      return dst[index]!;
    case 'one-minus-dst':
      return 1 - dst[index]!;
    case 'one-minus-src-alpha':
      return 1 - src[3]!;
  }
}
