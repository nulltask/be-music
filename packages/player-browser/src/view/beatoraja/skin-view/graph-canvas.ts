// How the skin view paints a drawn graph: its rects into a `Graphics` in the graph's own pixels, stretched over the
// destination as beatoraja stretches the texture it draws the graph into.

import { centerToAnchor } from '@be-music/skin-beatoraja';
import type { Container, Graphics } from 'pixi.js';
import type { BeatorajaSpriteProps } from '../../../skin/beatoraja/render.ts';
import type { GraphRect } from './graph-layout.ts';

/** Paints `rects` in order in place of what `graphics` held; neighbours of one colour go into one fill. */
export function paintGraphRects(graphics: Graphics, rects: readonly GraphRect[]): void {
  graphics.clear();
  for (const [index, { x, y, width, height, color, alpha = 1 }] of rects.entries()) {
    graphics.rect(x, y, width, height);
    const next = rects[index + 1];
    if (next?.color !== color || (next.alpha ?? 1) !== alpha) graphics.fill({ color, alpha });
  }
}

/** Stretches a graph of `size` pixels over its destination, with the destination's look and rotation centre. */
export function placeGraph(
  graph: Container,
  size: { readonly width: number; readonly height: number },
  center: number,
  props: BeatorajaSpriteProps,
): void {
  const anchor = centerToAnchor(center);
  graph.pivot.set(anchor.x * size.width, anchor.y * size.height);
  graph.x = props.x + (props.mirrorX ? 1 - anchor.x : anchor.x) * props.width;
  graph.y = props.y + (props.mirrorY ? 1 - anchor.y : anchor.y) * props.height;
  graph.scale.x = (props.width / size.width) * (props.mirrorX ? -1 : 1);
  graph.scale.y = (props.height / size.height) * (props.mirrorY ? -1 : 1);
  graph.alpha = props.alpha;
  graph.tint = props.tint;
  graph.angle = props.angle;
  graph.blendMode = props.blendMode;
}
