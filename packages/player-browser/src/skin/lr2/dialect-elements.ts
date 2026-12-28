/** What the elements only a skin of beatoraja's LR2 dialect has show for a value. */

import { beatorajaNumberRate, imageListIndex } from '@be-music/skin-beatoraja';
import type { LR2ImageRect, LR2ImageSetElement, LR2NumberRange } from '@be-music/skin-lr2';

/**
 * The picture a `#SRC_IMAGESET` shows for its value: the first one for a value past the end, and none for a negative
 * value or a picture the skin does not have.
 */
export function pickLR2ImageSetSource(
  imageSet: Pick<LR2ImageSetElement, 'sources'>,
  value: number | undefined,
): LR2ImageRect | undefined {
  const index = imageListIndex(value ?? 0, imageSet.sources.length);
  return index === undefined ? undefined : imageSet.sources[index];
}

/**
 * How far (0..1) a slider or a bar graph is: where its number stands between two values
 * (`#SRC_SLIDER_REFNUMBER`, `#SRC_BARGRAPH_REFNUMBER`), or else the value of its `type`. `undefined` draws nothing.
 */
export function resolveLR2RateValue(
  element: { readonly type: number; readonly numberRange?: LR2NumberRange },
  number: (num: number) => number | undefined,
  rate: (type: number) => number | undefined,
): number | undefined {
  const { numberRange: range } = element;
  return range === undefined ? rate(element.type) : beatorajaNumberRate(number(range.num), range);
}
