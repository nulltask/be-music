import type { Container, Text } from 'pixi.js';
import {
  addHUDText,
  addSkinNumber,
  addSkinText,
  type ChildPool,
  type HUDTextOptions,
  type SkinTextOptions,
} from '../pixi-kit/index.ts';
import { SYN_DISPLAY_FONT } from './style.ts';

const DIGIT = /\d/u;

/**
 * Skin text in Synesthesia's faces, with Orbitron's figures tabular: Orbitron's digits are proportional (a 1 is half
 * as wide as a 0), so a display-face text holding a digit is laid out in tabular cells ({@link addSkinNumber}) and
 * lines up down a list, unless `tabular` is `false`. Other text is drawn as it is.
 */
export function addSynesthesiaText(
  layer: Container,
  text: string,
  x: number,
  y: number,
  options: SkinTextOptions = {},
): Container {
  return options.fontFamily === SYN_DISPLAY_FONT && options.tabular !== false && DIGIT.test(text)
    ? addSkinNumber(layer, text, x, y, options)
    : addSkinText(layer, text, x, y, { ...options, squeezeShortOverflow: true });
}

export function addSynesthesiaHUDText(
  layer: Container,
  text: string,
  x: number,
  y: number,
  options: HUDTextOptions = {},
  pool?: ChildPool,
): Text {
  return addHUDText(layer, text, x, y, { ...options, squeezeShortOverflow: true }, pool);
}
