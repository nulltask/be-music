import {
  clampHoldSparkX,
  comboTier,
  effectProfile,
  hash01,
  holdSeed,
  holdSparks,
  type BeMusicBomb,
} from '@be-music/player-skin-sdk';
import type { Graphics } from 'pixi.js';
import { pointLayerFor, type PixiBombsContext, type PointLayer } from '../../pixi-kit/index.ts';
import { burstGrainCount, judgmentParticleMultiplier } from '../burst-budget.ts';
import { maskHitEffects } from '../playfield.ts';
import { synGlowTexture } from '../style.ts';
import { LANE_INK } from './game-lanes.ts';
import { PEARL, haloPalette } from './palette.ts';

export const HIT_MS = 540;

/** The first grains keep their paths as more hits join the frame and the budget is shared again. */
export function burstProfile({
  effects,
  settings,
  combo,
  bombs,
}: Pick<PixiBombsContext, 'effects' | 'settings' | 'combo' | 'bombs'>) {
  const { screenWide, amount } = effectProfile(effects);
  const tier = Math.min(comboTier(combo ?? 0), screenWide ? 4 : 2);
  const density = judgmentParticleMultiplier(settings);
  return {
    colors: haloPalette(settings),
    amount,
    grains: burstGrainCount(58, 8, tier, amount * density, bombs.length, 420 * density),
    intensity: 1 / Math.sqrt(Math.max(1, bombs.length / 2)),
  };
}

// A hit samples a contiguous window in this table. No per-grain allocation or random draws in the render loop.
const GRAINS = Array.from({ length: 2048 }, (_, i) => ({
  angle: hash01(i * 4) * Math.PI * 2,
  life: 0.46 + 0.54 * hash01(i * 4 + 1),
  speed: 0.25 + 0.75 * hash01(i * 4 + 2),
  size: hash01(i * 4 + 3),
}));

function burst(g: Graphics, points: PointLayer, bomb: BeMusicBomb, profile: ReturnType<typeof burstProfile>): void {
  const { amount, grains, intensity } = profile;
  const t = Math.max(0, bomb.elapsedMs / HIT_MS);
  if (t >= 1) return;
  const color = profile.colors[LANE_INK[bomb.kind].light];
  const cx = bomb.x + bomb.w / 2;
  const cy = bomb.y - 2;
  const unit = Math.max(10, Math.min(28, bomb.w));
  const flash = Math.max(0, 1 - t * 3.5);
  if (flash > 0) points.point(cx, cy, unit * 1.8, color, flash * intensity * 0.72);
  if (!amount) return;
  const radius = unit * (0.25 + (1 - (1 - t) ** 3) * amount);
  const fade = intensity * (1 - t) ** 2;
  // A round shock front, and a much flatter ring in the plane of the keyboard.
  g.circle(cx, cy, radius).stroke({ color, alpha: fade * amount, width: 1.2 });
  if (amount === 1) {
    g.ellipse(cx, cy, radius * 1.9, radius * 0.33).stroke({ color: PEARL, alpha: fade * 0.8, width: 0.8 });
  }
  const offset = Math.floor(hash01(bomb.seed) * GRAINS.length);
  for (let i = 0; i < grains; i++) {
    const grain = GRAINS[(offset + i) % GRAINS.length]!;
    const life = t / grain.life;
    if (life >= 1) continue;
    const travel = unit * amount * life * (2 - life);
    const angle = grain.angle + life * 0.65;
    const skirt = i % 3 === 0;
    const x = cx + travel * Math.cos(angle) * grain.speed * (skirt ? 2.6 : 1.2);
    const y = cy + travel * (skirt ? Math.sin(angle) * 0.36 : -grain.speed * (3.6 + Math.sin(angle)) + life);
    const alpha = (1 - life) * (0.45 + intensity * 0.45);
    const tint = grain.size > 0.94 ? PEARL : skirt && bomb.judge === 'PERFECT' ? profile.colors.secondary : color;
    points.point(x, y, (1.2 + grain.size * 2.8) * (1 - life * 0.5), tint, alpha);
    if (grain.size > 0.94 && amount === 1) {
      points.point(x, y, 10, color, alpha * 0.22);
      points.trail(x, y, (cx - x) * 0.13, (cy - y) * 0.13, 5, 1.4, color, alpha * 0.45);
    }
  }
}

export function renderBombs(context: PixiBombsContext): void {
  const { layer, lanes, bombs, nowMs, pool } = context;
  if (!bombs.length && !lanes?.some((lane) => lane.holding)) return;
  maskHitEffects(layer, lanes);
  const g = pool.acquireGraphics();
  g.blendMode = 'add';
  const points = pointLayerFor(g, synGlowTexture());
  const profile = burstProfile(context);
  for (const lane of lanes ?? []) {
    if (!lane.holding || lane.holdStartedAtMs === undefined) continue;
    const cx = lane.x + lane.w / 2;
    const light = profile.colors[LANE_INK[lane.kind].light];
    points.point(cx, lane.bottom - 2, lane.w * 1.6, light, 0.55);
    if (!profile.amount) continue;
    const age = nowMs - lane.holdStartedAtMs;
    const sparks = holdSparks(age, holdSeed(lane.channel, lane.holdStartedAtMs), lane.w, {
      intervalMs: 40 / profile.amount,
      maxRise: lane.bottom - (lane.holdTop ?? lane.top) - 4,
    });
    for (const spark of sparks) {
      const x = clampHoldSparkX(cx + spark.offsetX, spark.size * 2, lane.x, lane.w);
      points.point(x, lane.bottom - spark.rise, spark.size * 2, light, spark.alpha);
    }
  }
  for (const bomb of bombs) burst(g, points, bomb, profile);
}
