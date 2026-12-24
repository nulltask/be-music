import type { Container } from 'pixi.js';
import { addSkinNumber, addSkinText, type SkinTextOptions } from '../pixi-kit/index.ts';
import { DIM, DISPLAY_FONT, STAR, TEXT_FONT } from './style.ts';

const DIGIT = /\d/u;

/**
 * Text on a screen that is rebuilt (select, decide, result), its capitals centred on `y`. Orbitron's figures differ in
 * width, so a display text holding a digit is laid out in even cells and lines up down a list. A spaced caption
 * (`2P GAUGE`) is a word, not a figure, and keeps its spacing.
 */
export function addText(
  layer: Container,
  text: string,
  x: number,
  y: number,
  options: SkinTextOptions = {},
): Container {
  const look = { fill: STAR, fontFamily: TEXT_FONT, anchorY: 0.5, ...options };
  return look.fontFamily === DISPLAY_FONT && !look.letterSpacing && DIGIT.test(text)
    ? addSkinNumber(layer, text, x, y, look)
    : addSkinText(layer, text, x, y, { ...look, squeezeShortOverflow: true });
}

/** A small label in the display face. */
export function caption(fill: number = DIM, size = 9): SkinTextOptions {
  return { size, fill, fontFamily: DISPLAY_FONT, letterSpacing: 2 };
}

/** A figure or a word in the display face. */
export function display(size: number, fill: number = STAR): SkinTextOptions {
  return { size, fill, fontFamily: DISPLAY_FONT };
}

/** Where `node`, one of {@link addText}'s, starts to show: a figure stands in the middle of its cell. */
export function leftOf(node: Container): number {
  return node.x + node.getLocalBounds().minX * node.scale.x;
}

/** Where `node`, one of {@link addText}'s, ends. */
export function rightOf(node: Container): number {
  return node.x + node.getLocalBounds().maxX * node.scale.x;
}
