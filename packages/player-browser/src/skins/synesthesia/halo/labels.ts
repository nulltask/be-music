import { CanvasTextMetrics } from 'pixi.js';
import { resolveSkinTextStyle } from '../../pixi-kit/index.ts';
import { SYN_TEXT_FONT } from '../style.ts';

/** A stationary label ends at a grapheme boundary. The focused row can still scroll the full text. */
export function fitLabel(value: string, width: number, measure: (label: string) => number): string {
  if (measure(value) <= width) return value;
  const letters = CanvasTextMetrics.graphemeSegmenter(value);
  let low = 0;
  let high = letters.length;
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    if (measure(`${letters.slice(0, middle).join('')}…`) <= width) low = middle;
    else high = middle;
  }
  return `${letters.slice(0, low).join('').trimEnd()}…`;
}

export function stationaryLabel(value: string, width: number, size: number): string {
  if (typeof document === 'undefined') return value;
  const style = resolveSkinTextStyle({ size, fontFamily: SYN_TEXT_FONT, weight: '500' });
  return fitLabel(value, width, (label) => CanvasTextMetrics.measureText(label, style).width);
}
