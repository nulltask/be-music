import type { BLEND_MODES } from 'pixi.js';
import { COVERAGE_ALPHA, type SkinBlendState } from '../blend-state.ts';

/**
 * LR2's `blend` column (`#DST_*` column 12) as Pixi blend modes. LR2 passes the number to DxLib's `SetDrawBlendMode`,
 * so the codes are DxLib's `DX_BLENDMODE_*`:
 *
 * | Code | DxLib          | Drawn as                                                                                   |
 * | ---- | -------------- | ------------------------------------------------------------------------------------------ |
 * | 0    | `NOBLEND`      | the source over the destination, the row's alpha ignored ({@link resolveLR2DrawAlpha})     |
 * | 1    | `ALPHA`        | the normal blend                                                                           |
 * | 2    | `ADD`          | `dst + src × a`                                                                            |
 * | 3    | `SUB`          | `dst − src × a`                                                                            |
 * | 4    | `MUL`          | `dst × src`                                                                                |
 * | 5    | `SUB2`         | `src × a − dst`                                                                            |
 * | 9    | `INVDESTCOLOR` | `src × (1 − dst)`                                                                          |
 * | 10   | `INVSRC`       | the normal blend of the source with its colours inverted ({@link invertsLR2SourceColor})   |
 * | 11   | `MULA`         | `dst × src`, by the source's alpha                                                         |
 *
 * Codes 4 and 9 are beatoraja's own (`beatoraja/blend.ts`): a transparent texel leaves the destination as it was. Any
 * other code draws as the normal blend.
 */
export function mapLR2BlendMode(blend: number): BLEND_MODES {
  switch (blend) {
    case 2:
      return 'add';
    case 3:
      return 'lr2-subtract' as BLEND_MODES;
    case 4:
    case 11:
      return 'beatoraja-multiply' as BLEND_MODES;
    case 5:
      return 'lr2-subtract-from-source' as BLEND_MODES;
    case 9:
      return 'beatoraja-invert' as BLEND_MODES;
    default:
      return 'normal';
  }
}

/** The Pixi blend modes Be-Music registers for LR2's codes 3 and 5. */
export type LR2CustomBlendMode = 'lr2-subtract' | 'lr2-subtract-from-source';

/**
 * The blend state of each custom mode. Premultiplied colour already carries `src × a`, so the factors are plain ones. A
 * transparent texel subtracts nothing under code 3; under code 5 it leaves black, as DxLib's equation does.
 */
export const LR2_BLEND_STATES: Readonly<Record<LR2CustomBlendMode, SkinBlendState>> = {
  'lr2-subtract': { color: ['one', 'one'], colorOperation: 'reverse-subtract', alpha: COVERAGE_ALPHA },
  'lr2-subtract-from-source': { color: ['one', 'one'], colorOperation: 'subtract', alpha: COVERAGE_ALPHA },
};

/** Whether `blend` draws its source with the colours inverted: DxLib's `INVSRC`. */
export function invertsLR2SourceColor(blend: number): boolean {
  return blend === 10;
}

/**
 * The alpha LR2 draws a destination with. Blend 0 (`NOBLEND`) ignores the alpha column, so a row that fades from 0
 * shows at once; every other blend skips a row whose alpha is below 2 of 255 (OpenLR2 `LRDrawImg`).
 */
export function resolveLR2DrawAlpha(destination: { readonly blend: number; readonly alpha: number }): number {
  if (destination.blend === 0) return 1;
  return destination.alpha * 255 < 2 ? 0 : destination.alpha;
}
