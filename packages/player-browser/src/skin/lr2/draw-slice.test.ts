import { Container, Sprite, Text } from 'pixi.js';
import { describe, expect, it } from 'vite-plus/test';
import { LR2DrawSlice } from './draw-slice.ts';

/** The visible leaves of `layer` by label, bottom first. */
function drawn(layer: Container): string[] {
  const labels: string[] = [];
  const visit = (node: Container): void => {
    if (!node.visible) return;
    if (node instanceof Sprite || node instanceof Text || node.label?.startsWith('node')) labels.push(node.label);
    else for (const child of node.children) visit(child);
  };
  visit(layer);
  return labels;
}

function node(label: string): Container {
  const container = new Container();
  container.label = label;
  return container;
}

describe('LR2DrawSlice', () => {
  it('draws sprites, system texts and bitmap texts in the order they are asked for', () => {
    const layer = new Container();
    const slice = new LR2DrawSlice(layer);
    slice.begin();
    slice.acquireSprite().label = 'frame';
    slice.acquireText().label = 'title';
    slice.acquireSprite().label = 'plate';
    slice.addNode(node('node-artist'));
    slice.acquireText().label = 'genre';
    slice.addNode(node('node-bpm'));
    slice.acquireSprite().label = 'cover';
    slice.end();
    expect(drawn(layer)).toEqual(['frame', 'title', 'plate', 'node-artist', 'genre', 'node-bpm', 'cover']);
  });

  it('keeps the elements of one kind in one segment', () => {
    const layer = new Container();
    const slice = new LR2DrawSlice(layer);
    slice.begin();
    for (let index = 0; index < 3; index += 1) slice.acquireSprite();
    slice.acquireText();
    slice.addNode(node('node'));
    slice.end();
    expect(layer.children).toHaveLength(1);
  });

  it('hides what a later frame does not draw and draws the same children again', () => {
    const layer = new Container();
    const slice = new LR2DrawSlice(layer);
    const title = node('node-title');
    const frame = (full: boolean): void => {
      slice.begin();
      slice.acquireSprite().label = 'frame';
      if (full) {
        slice.addNode(title);
        slice.acquireSprite().label = 'cover';
      }
      slice.end();
    };
    frame(true);
    const sprites = layer.children.length;
    frame(false);
    expect(drawn(layer)).toEqual(['frame']);
    expect(title.parent).toBeNull();
    frame(true);
    expect(drawn(layer)).toEqual(['frame', 'node-title', 'cover']);
    expect(layer.children).toHaveLength(sprites);
  });

  it('leaves the nodes to their owner when it is destroyed', () => {
    const layer = new Container();
    const slice = new LR2DrawSlice(layer);
    const title = node('node-title');
    slice.begin();
    slice.addNode(title);
    slice.end();
    slice.destroy();
    expect(title.destroyed).toBe(false);
    expect(layer.children).toHaveLength(0);
  });
});
