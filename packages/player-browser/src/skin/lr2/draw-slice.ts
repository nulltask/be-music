/**
 * A layer of an LR2 skin's elements, drawn in the order they are asked for.
 *
 * LR2 draws every element in the order the skin declares it, whatever its kind, while a `ChildPool` keeps its texts
 * over its sprites. A slice therefore splits its layer into segments, each a pool with its bitmap-font texts over it,
 * and goes on to the next segment when an element has to be drawn over what the current one keeps on top.
 */

import { Container, type Sprite, type Text } from 'pixi.js';
import { ChildPool } from '../../stage/pixi-utils.ts';
import type { SpriteSink } from './render.ts';

/** What the last drawn child of a segment is, by its height in the segment. */
const Top = { Sprite: 0, Text: 1, Node: 2 } as const;

interface Segment {
  readonly host: Container;
  readonly pool: ChildPool;
  /** The bitmap-font texts of the segment, over the pool's children. */
  readonly nodeHost: Container;
  readonly nodes: Container[];
}

/** See the module comment. A frame draws between {@link begin} and {@link end}. */
export class LR2DrawSlice implements SpriteSink {
  private readonly layer: Container;
  private readonly segments: Segment[] = [];
  private current = 0;
  private top: number = Top.Sprite;

  public constructor(layer: Container) {
    this.layer = layer;
  }

  /** Starts a frame. */
  public begin(): void {
    this.open(0);
  }

  /** A sprite over everything drawn so far this frame (see `ChildPool.acquireSprite`). */
  public acquireSprite(): Sprite {
    if (this.top > Top.Sprite) this.open(this.current + 1);
    return this.segment().pool.acquireSprite();
  }

  /** A system-font text over everything drawn so far this frame (see `ChildPool.acquireText`). */
  public acquireText(content?: string, style?: unknown): Text {
    if (this.top > Top.Text) this.open(this.current + 1);
    this.top = Top.Text;
    return this.segment().pool.acquireText(content, style);
  }

  /** Puts `node`, which the caller keeps, over everything drawn so far this frame. */
  public addNode(node: Container): void {
    this.top = Top.Node;
    this.segment().nodes.push(node);
  }

  /**
   * Ends the frame: hides what it did not draw. The layer's tree changes only where the frame's nodes differ from the
   * last one's, as adding a child Pixi already holds rebuilds the render group's draw list.
   */
  public end(): void {
    for (let index = 0; index < this.segments.length; index += 1) {
      const segment = this.segments[index]!;
      const drawn = index <= this.current;
      if (!drawn) {
        segment.pool.begin();
        segment.nodes.length = 0;
      }
      segment.pool.end();
      segment.host.visible = drawn;
      syncChildren(segment.nodeHost, segment.nodes);
    }
  }

  /** Frees the slice's own children; the nodes stay their owner's. A later frame starts from an empty layer. */
  public destroy(): void {
    for (const { host, pool, nodeHost } of this.segments) {
      nodeHost.removeChildren();
      pool.destroy();
      host.destroy({ children: true });
    }
    this.segments.length = 0;
  }

  private open(index: number): void {
    this.current = index;
    this.top = Top.Sprite;
    const segment = this.segment();
    segment.pool.begin();
    segment.nodes.length = 0;
  }

  private segment(): Segment {
    let segment = this.segments[this.current];
    if (segment === undefined) {
      const host = new Container();
      host.label = `slice[${this.current}]`;
      const pool = new ChildPool(host);
      const nodeHost = host.addChild(new Container());
      this.layer.addChild(host);
      segment = { host, pool, nodeHost, nodes: [] };
      this.segments.push(segment);
    }
    return segment;
  }
}

function syncChildren(host: Container, nodes: readonly Container[]): void {
  if (holdsExactly(host, nodes)) return;
  host.removeChildren();
  if (nodes.length > 0) host.addChild(...nodes);
}

function holdsExactly({ children }: Container, nodes: readonly Container[]): boolean {
  if (children.length !== nodes.length) return false;
  for (let index = 0; index < nodes.length; index += 1) if (children[index] !== nodes[index]) return false;
  return true;
}
