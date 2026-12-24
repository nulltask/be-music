import { clampHoldSparkX, holdSeed, holdSparks, type BeMusicLaneFrame } from '@be-music/player-skin-sdk';
import { glowTexture } from './glow-texture.ts';
import type { ChildPool } from './pools.ts';

/**
 * Width (px) of a hold ember's bright core: its glow sprite is drawn larger, but fades out well inside its square, so
 * this is the part kept inside the held note.
 */
const EMBER_CORE = 8;

/** Sparks a held lane gives off at most, at full effects (`holdSparks`' default: one every 45 ms for 520 ms). */
const SPARK_INTERVAL_MS = 45;

/**
 * While a long note is held, its lane burns on the judgement line: a glow that breathes in the lane's colour
 * (`colorOf`), and a stream of embers rising from it for as long as the hold lasts. Additive, like the bursts, so a held
 * lane reads as lit. `amount` thins the embers (reduced effects) and drops them at 0 (effects off), leaving only the
 * glow.
 */
export function drawHoldEmbers(
  pool: ChildPool,
  lanes: readonly BeMusicLaneFrame[],
  nowMs: number,
  amount: number,
  colorOf: (kind: BeMusicLaneFrame['kind']) => number,
): void {
  const glow = glowTexture();
  for (const lane of lanes) {
    if (lane.holding !== true || lane.holdStartedAtMs === undefined) continue;
    const ageMs = nowMs - lane.holdStartedAtMs;
    const color = colorOf(lane.kind);
    const centerX = lane.x + lane.w / 2;
    const halo = pool.acquireSprite();
    halo.texture = glow;
    halo.anchor.set(0.5);
    halo.blendMode = 'add';
    halo.width = Math.max(14, lane.w) * 1.8;
    halo.height = Math.max(10, lane.w) * 1.4;
    halo.position.set(centerX, lane.bottom - 2);
    halo.tint = color;
    halo.alpha = 0.65 + 0.25 * Math.sin(ageMs / 90);
    if (amount <= 0) continue;
    // The embers stay on the held note, under its end and inside its width, so the end stays easy to see.
    const sparks = holdSparks(ageMs, holdSeed(lane.channel, lane.holdStartedAtMs), lane.w, {
      intervalMs: SPARK_INTERVAL_MS / amount,
      riseSpeed: 0.22,
      maxRise: lane.holdTop === undefined ? undefined : lane.bottom - lane.holdTop - EMBER_CORE / 2,
    });
    for (const spark of sparks) {
      const ember = pool.acquireSprite();
      ember.texture = glow;
      ember.anchor.set(0.5);
      ember.blendMode = 'add';
      const size = spark.size * 5;
      ember.width = size;
      ember.height = size;
      ember.position.set(
        clampHoldSparkX(centerX + spark.offsetX, Math.min(size, EMBER_CORE), lane.x, lane.w),
        lane.bottom - spark.rise,
      );
      // White-hot when born, cooling into the lane's colour as it rises.
      ember.tint = spark.alpha > 0.7 ? 0xffffff : color;
      ember.alpha = spark.alpha;
    }
  }
}
