import type { Container } from 'pixi.js';
import { easeOutCubic } from '@be-music/player-skin-sdk';

interface Entrance {
  readonly node: Container;
  readonly startedAtMs: number;
  readonly durationMs: number;
  readonly dx: number;
  readonly dy: number;
  /** Where the node rests, and how opaque it is there. */
  readonly x: number;
  readonly y: number;
  readonly alpha: number;
}

/**
 * Nodes on their way in. A screen that is rebuilt only when something changes places everything where it rests and lets
 * the frames in between move it there, so a step of the cursor costs one rebuild, not twenty.
 */
export class Entrances {
  private moving: Entrance[] = [];

  /** Forgets the last rebuild's nodes: they are gone with its layer. */
  public reset(): void {
    this.moving = [];
  }

  /** Brings `node` in from (`dx`, `dy`) px away, fading up, from `startedAtMs` on. */
  public add(node: Container, startedAtMs: number, durationMs: number, dx: number, dy = 0): void {
    this.moving.push({ node, startedAtMs, durationMs, dx, dy, x: node.x, y: node.y, alpha: node.alpha });
  }

  public step(nowMs: number): void {
    if (this.moving.length === 0) return;
    this.moving = this.moving.filter(({ node, startedAtMs, durationMs, dx, dy, x, y, alpha }) => {
      if (node.destroyed) return false;
      const elapsed = (nowMs - startedAtMs) / durationMs;
      const rest = 1 - easeOutCubic(Math.max(0, Math.min(1, elapsed)));
      node.position.set(x + dx * rest, y + dy * rest);
      node.alpha = alpha * (1 - rest);
      return elapsed < 1;
    });
  }
}
