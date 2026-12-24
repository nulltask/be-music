import { CLEAR_LAMP_COLORS, resolveClearLampLight, type BeMusicClearLamp } from '@be-music/player-skin-sdk';
import { Container, Graphics } from 'pixi.js';
import { STAR } from './style.ts';
import { quad, spillTexture } from './textures.ts';

interface LitLamp {
  readonly node: Container;
  readonly lamp: BeMusicClearLamp;
  readonly phase: number;
  /** How opaque the rebuild left it: a row fading out at the list's edge keeps its lamp as faint. */
  readonly alpha: number;
}

/**
 * The clear lamps on the select screen. Each is drawn white and takes its light every frame, so a lamp flickers and a
 * FULL COMBO runs through its hues without a rebuild.
 */
export class ClearLamps {
  private lamps: LitLamp[] = [];

  /** Forgets the last rebuild's lamps: they are gone with its layer. */
  public reset(): void {
    this.lamps = [];
  }

  /** Lights `node`, drawn white, as `lamp`, its flicker `phase` (0..1) of a cycle behind the first one's. */
  public light(node: Container, lamp: BeMusicClearLamp, phase = 0): void {
    this.lamps.push({ node, lamp, phase, alpha: node.alpha });
  }

  /**
   * A lamp along the left edge of a bar `h` px tall at (`x`, `y`): a solid upright, its light spilling into the bar.
   * Nothing without a record.
   */
  public add(layer: Container, lamp: BeMusicClearLamp | undefined, x: number, y: number, h: number, phase = 0): void {
    if (lamp === undefined || lamp === 'NO_PLAY') return;
    const node = new Graphics();
    node.label = `chromesthesia-select/lamp[${lamp}]`;
    node.blendMode = 'add';
    quad(node, spillTexture(), STAR, 0.4, x + 3, y, 34, h);
    node.rect(x, y, 3, h).fill({ color: STAR });
    layer.addChild(node);
    this.light(node, lamp, phase);
  }

  /** `still` holds every lamp at its plain colour. */
  public tick(nowMs: number, still: boolean): void {
    for (const { node, lamp, phase, alpha } of this.lamps) {
      if (node.destroyed) continue;
      const light = still ? { color: CLEAR_LAMP_COLORS[lamp], alpha: 1 } : resolveClearLampLight(lamp, nowMs, phase);
      node.tint = light.color;
      node.alpha = alpha * light.alpha;
    }
  }
}
