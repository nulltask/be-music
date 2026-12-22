import { type HaloPalette } from './palette.ts';
import { hash01, type BeMusicEffectLevel } from '@be-music/player-skin-sdk';
import { Container, Graphics } from 'pixi.js';
import { pointLayerFor } from '../../pixi-kit/index.ts';
import { synGlowTexture } from '../style.ts';

const TAU = Math.PI * 2;
const THREADS = 32;
const GRAINS = 256;

/** Keep the same strands at lower densities. Off is a still print of the ring, including on a silent stage. */
export function fieldPose(seconds: number, drive: number, effects: BeMusicEffectLevel) {
  const full = effects === 'full';
  const energy = effects === 'off' ? 0 : Math.max(0, Math.min(1, drive)) * (full ? 1 : 0.25);
  return {
    time: seconds * (full ? 1 : effects === 'reduced' ? 0.35 : 0),
    energy,
    stride: full ? 1 : 2,
  };
}

// Fixed grain offsets keep the powder attached to the silk as it moves, with occasional bright motes in front.
const DUST = Float32Array.from({ length: THREADS * GRAINS }, (_, i) => hash01(i * 7 + 5));
const LIGHT = Float32Array.from({ length: THREADS * GRAINS }, (_, i) => hash01(i * 11 + 13));

/** A dark sky, a ribbon of airborne dust and a standing wave wrapped round the focused item. */
export class HaloField {
  readonly view = new Container();
  private readonly ground = new Graphics();
  private readonly anchor = new Graphics();
  private background?: number;
  private width = 0;
  private height = 0;

  constructor() {
    this.view.label = 'halo/field';
    this.anchor.blendMode = 'add';
    this.view.addChild(this.ground, this.anchor);
  }

  update(
    width: number,
    height: number,
    seconds: number,
    drive: number,
    effects: BeMusicEffectLevel,
    cx: number,
    cy: number,
    radius: number,
    colors: HaloPalette,
  ): void {
    if (this.width !== width || this.height !== height || this.background !== colors.base) {
      this.background = colors.base;
      this.width = width;
      this.height = height;
      this.ground.clear().rect(0, 0, width, height).fill(colors.base);
    }
    const points = pointLayerFor(this.anchor, synGlowTexture());
    const { time, energy, stride } = fieldPose(seconds, drive, effects);
    const size = radius * (1 + 0.045 * energy);
    points.point(cx - size * 0.8, cy, size * 7, colors.glow, 0.24);
    points.point(cx + size, cy - size * 0.6, size * 5, colors.halo, 0.22);
    points.point(width * 0.94, height * 0.88, width, colors.haze, 0.22);

    // A slower plane of sparse stars behind the wave.
    for (let i = 0; i < 480; i += stride) {
      const depth = LIGHT[i]!;
      const x = ((DUST[i]! + time * 0.003 * depth) % 1) * width;
      const y = DUST[500 + i]! * height;
      points.point(x, y, 0.8 + depth * 2.4, colors.star, 0.25 + 0.18 * Math.sin(time + i));
    }
    for (let i = 0; i < 1800; i += stride) {
      const u = (DUST[i]! + time * 0.018) % 1;
      const offset = LIGHT[i]! - 0.5;
      const wave = Math.sin(9 * u + time * 0.47 + offset * 2);
      const x = u * width;
      const y = cy + size * (0.55 * wave + offset * 0.65 + (DUST[i + 2000]! - 0.5) ** 3 * 3);
      const fade = Math.min(1, Math.abs(x - cx) / size);
      points.point(x, y, 1 + LIGHT[i + 2000]! * 2, wave > 0 ? colors.primary : colors.wave, fade * 0.3);
    }

    // Vary the phase across the width of the ribbon. Where folds cross, additive light pools in narrow caustics.
    for (let j = 0; j < THREADS; j += stride) {
      const v = j / (THREADS - 1) - 0.5;
      const phase = v * 3.8;
      const drift = time * 0.15 + j * 0.011;
      for (let k = 0; k < GRAINS; k++) {
        const i = j * GRAINS + k;
        const light = LIGHT[i]!;
        const dust = DUST[i]! - 0.5;
        const angle = (TAU * (k + dust * 0.7)) / GRAINS + drift;
        const crest = Math.sin(3 * angle + phase + time * 0.7);
        const fold = Math.sin(5 * angle - phase * 0.6 - time * 0.9);
        const spread = light > 0.82 ? dust * 0.55 : dust * 0.032;
        const r = size * (1 + v * 0.24 + crest * 0.115 + fold * (0.05 + 0.055 * energy) + spread);
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        const near = 0.5 + 0.5 * Math.cos(angle * 2 - phase + time * 0.55);
        const warm = Math.cos(angle - time * 0.22 + phase * 0.35) > 0.56;
        const color = warm ? colors.secondary : fold > 0.55 ? colors.fold : colors.primary;
        const alpha = (0.18 + near * 0.42 + energy * 0.14) * (stride === 1 ? 1 : 1.45);
        points.point(x, y, 1.1 + near + light * 0.8, color, alpha);
        if (light > 0.965) {
          points.point(x, y, 3.6, 0xfffbee, alpha);
          points.point(x, y, 12 + 10 * near, color, alpha * 0.22);
        } else if (k % 12 === 0) {
          points.point(x, y, size * 0.62, color, 0.012 + 0.014 * near);
        }
      }
    }
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }
}
