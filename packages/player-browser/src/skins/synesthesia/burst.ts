import type { Graphics } from 'pixi.js';
import { type PointLayer, pointLayerFor } from '../pixi-kit/index.ts';
import { markPoint, markTrail } from './grains.ts';
import { burstParticles, type BurstParticle } from './space.ts';
import { synGlowTexture } from './style.ts';

/**
 * The particles a hit throws out: the sparks that leap off the judgement line and the skirt of powder along it.
 *
 * A busy pattern keeps thousands of them in the air, so what a particle keeps for its whole flight (direction, size,
 * lifetime, colour) is packed into a typed array when the hit lands, and the loops below only move and fade it.
 */

/**
 * Fields of a particle: its direction times its launch speed (x, y, z), the speed, size and lifetime, and how far each
 * channel (red, green, blue) of its hue lies under full light. Mixing `saturation` of that shortfall into white is the
 * hue at that saturation, so a particle cools from white into its hue without a hue conversion of its own per frame.
 */
const STRIDE = 9;

/** The particles of one hit. */
export interface BurstField {
  seed: number;
  /** Hue (0..1) its particles vary around. */
  hue: number;
  count: number;
  data: Float64Array;
}

/** How much of a channel (`offset`: 0 red, 4 green, 2 blue) the pure hue `hue` leaves out. */
function hueShortfall(hue: number, offset: number): number {
  const sector = ((((hue % 1) + 1) % 1) * 6 + offset) % 6;
  // A channel is full for the two sixths around its own hue, gone for the two across, and ramps in between.
  const distance = sector > 3 ? 6 - sector : sector;
  return distance < 1 ? 0 : distance > 2 ? 1 : distance - 1;
}

/** `count` particles of the hit `seed` around `hue`, written into `field`'s storage when one is given. */
export function burstField(seed: number, hue: number, count: number, field?: BurstField): BurstField {
  const particles: readonly BurstParticle[] = burstParticles(seed, count, SCRATCH_PARTICLES);
  const data = field && field.data.length >= count * STRIDE ? field.data : new Float64Array(count * STRIDE);
  for (let index = 0, at = 0; index < count; index += 1, at += STRIDE) {
    const { direction, speed, size, hueShift, life } = particles[index]!;
    data[at] = direction.x * speed;
    data[at + 1] = direction.y * speed;
    data[at + 2] = direction.z * speed;
    data[at + 3] = speed;
    data[at + 4] = size;
    data[at + 5] = life;
    data[at + 6] = hueShortfall(hue + hueShift, 0);
    data[at + 7] = hueShortfall(hue + hueShift, 4);
    data[at + 8] = hueShortfall(hue + hueShift, 2);
  }
  if (field === undefined) return { seed, hue, count, data };
  field.seed = seed;
  field.hue = hue;
  field.count = count;
  field.data = data;
  return field;
}

const SCRATCH_PARTICLES: BurstParticle[] = [];

/** Fields kept for the hits still in the air; the oldest one's storage goes to the next hit. */
const FIELD_LIMIT = 32;

/** The fields of recent hits, so each is made once and drawn for its whole flight. */
export class BurstFields {
  private readonly fields: BurstField[] = [];
  /** The next field to take over once all are in use. */
  private oldest = 0;

  public get(seed: number, hue: number, count: number): BurstField {
    const { fields } = this;
    for (const field of fields) if (field.seed === seed && field.hue === hue && field.count >= count) return field;
    if (fields.length < FIELD_LIMIT) {
      const field = burstField(seed, hue, count);
      fields.push(field);
      return field;
    }
    const field = burstField(seed, hue, count, fields[this.oldest]);
    this.oldest = (this.oldest + 1) % FIELD_LIMIT;
    return field;
  }
}

/** The colour a particle of `data` (at `at`) shows with `saturation` of its hue. */
function particleColor(data: Float64Array, at: number, saturation: number): number {
  const light = 255 * saturation;
  // Adding a half and dropping the fraction rounds, for the channels are never negative.
  const r = (255.5 - light * data[at + 6]!) | 0;
  const g = (255.5 - light * data[at + 7]!) | 0;
  const b = (255.5 - light * data[at + 8]!) | 0;
  return (r << 16) | (g << 8) | b;
}

/** Where a hit is and how far along. */
export interface BurstPose {
  cx: number;
  cy: number;
  /** The lane's width, which scales the burst. */
  unit: number;
  /** 0..1 through the burst. */
  t: number;
  /** Radians the burst has turned around the vertical axis. */
  spin: number;
  /** How far the particles fly. */
  radius: number;
  /** How far gravity pulls them back down. */
  gravity: number;
  /** 0..1: how much room the hit has to be bright among the others. */
  crowd: number;
}

/** Distance of the camera from a burst's centre. */
const BURST_FOCAL = 260;
/** Grain size (0.4..1) from which a spark leaves a hairline trail / carries a glow; the rest is fine powder. */
const POWDER_TRAIL_SIZE = 0.85;
const POWDER_GLINT_SIZE = 0.94;

/** How far (0..1) a particle has flown at `life` (0..1): quickly at first, slowing down. */
function flown(life: number): number {
  const rest = 1 - life;
  return 1 - rest * rest * rest;
}

/** How far (0..1) of its launch a spark has risen at `life` (0..1). */
function risen(life: number): number {
  const rest = 1 - life;
  return 1 - rest * rest;
}

/**
 * The sparks: hairline trails and powder grains, and a soft glint on the coarsest few. They leave white-hot and cool
 * into the lane's hue. Everything is additive, so the draw order is free and no depth sort is needed.
 *
 * Fountain shaping: the sideways spread is narrowed so neighbouring lanes do not merge into one white band, and an
 * upward launch makes the sparks visibly leap off the line before gravity bends them back.
 */
export function drawSparks(graphics: Graphics, field: BurstField, count: number, pose: BurstPose): void {
  const { data } = field;
  const { cx, cy, t, crowd, radius, gravity } = pose;
  const cos = Math.cos(pose.spin);
  const sin = Math.sin(pose.spin);
  const launch = pose.unit * 2.8;
  const layer = pointLayerFor(graphics);
  const glints = pointLayerFor(graphics, synGlowTexture());
  const last = Math.min(count, field.count) * STRIDE;
  for (let at = 0; at < last; at += STRIDE) {
    const life = t / data[at + 5]!;
    if (life >= 1) continue;
    const travel = flown(life) * radius;
    const px = data[at]! * travel * 0.55;
    const pz = data[at + 2]! * travel * 0.8;
    const depth = BURST_FOCAL - px * sin + pz * cos;
    if (depth <= 1e-3) continue;
    const scale = BURST_FOCAL / depth;
    const py = (data[at + 1]! * travel + gravity * life * life) * 1.1 - launch * data[at + 3]! * risen(life);
    const x = cx + (px * cos + pz * sin) * scale;
    const y = cy + py * scale;
    const size = data[at + 4]!;
    // Only the coarser grains leave a short, hairline trail; the powder itself just drifts.
    if (size >= POWDER_TRAIL_SIZE) drawSparkTrail(layer, data, at, pose, cos, sin, x, y, scale);
    const saturation = 0.45 + life * 1.8;
    const color = particleColor(data, at, saturation < 0.9 ? saturation : 0.9);
    const alpha = (1 - life) ** 0.8 * (0.65 + 0.35 * crowd);
    if (size < POWDER_GLINT_SIZE) {
      const side = (0.6 + size) * scale * (1 - life * 0.5);
      markPoint(layer, x, y, side < 0.7 ? 0.7 : side, color, alpha);
    } else {
      glints.point(x, y, (1.6 + 2.4 * size) * scale * Math.sqrt(1 - life), color, alpha);
    }
  }
}

/** The trail behind the spark at `at`, now at `(x, y)`: from where it was a moment ago. */
function drawSparkTrail(
  layer: PointLayer,
  data: Float64Array,
  at: number,
  pose: BurstPose,
  cos: number,
  sin: number,
  x: number,
  y: number,
  scale: number,
): void {
  const life = pose.t / data[at + 5]!;
  const alpha = (1 - life) * 0.45;
  const past = life > 0.07 ? life - 0.07 : 0;
  const travel = flown(past) * pose.radius;
  const px = data[at]! * travel * 0.55;
  const pz = data[at + 2]! * travel * 0.8;
  const py =
    (data[at + 1]! * travel + pose.gravity * past * past) * 1.1 - pose.unit * 2.8 * data[at + 3]! * risen(past);
  const pastDepth = BURST_FOCAL - px * sin + pz * cos;
  // Behind the camera, the trail starts in the middle of the burst.
  const pastScale = pastDepth <= 1e-3 ? 0 : BURST_FOCAL / pastDepth;
  const width = scale * data[at + 4]!;
  markTrail(
    layer,
    pose.cx + (px * cos + pz * sin) * pastScale,
    pose.cy + py * pastScale,
    x,
    y,
    width < 0.5 ? 0.5 : width,
    particleColor(data, at, Math.min(0.9, 0.35 + life * 2)),
    alpha,
  );
}

/**
 * The skirt: fine, dimmer powder thrown out sideways along the judgement line. It rises at most about a lane's width and
 * settles back, so the burst reads fuller while the lanes above, where the next notes fall, stay clear.
 */
export function drawSkirt(graphics: Graphics, field: BurstField, count: number, pose: BurstPose): void {
  const { data } = field;
  const { cx, cy, t, unit, gravity } = pose;
  const cos = Math.cos(pose.spin);
  const sin = Math.sin(pose.spin);
  const radius = pose.radius * 0.85;
  const brightness = 0.45 + 0.25 * pose.crowd;
  const layer = pointLayerFor(graphics);
  const last = Math.min(count, field.count) * STRIDE;
  for (let at = 0; at < last; at += STRIDE) {
    const life = t / data[at + 5]!;
    if (life >= 1) continue;
    const travel = flown(life) * radius;
    const px = data[at]! * travel * 1.1;
    const pz = data[at + 2]! * travel * 0.9;
    const depth = BURST_FOCAL - px * sin + pz * cos;
    if (depth <= 1e-3) continue;
    const scale = BURST_FOCAL / depth;
    const drop = (data[at + 1]! * travel + gravity * life * life) * 0.25 - unit * 0.7 * data[at + 3]! * risen(life);
    const py = drop < unit * 0.4 ? drop : unit * 0.4;
    const saturation = 0.55 + life * 1.5;
    const side = (0.5 + 0.7 * data[at + 4]!) * scale * (1 - life * 0.5);
    markPoint(
      layer,
      cx + (px * cos + pz * sin) * scale,
      cy + py * scale,
      side < 0.6 ? 0.6 : side,
      particleColor(data, at, saturation < 0.9 ? saturation : 0.9),
      (1 - life) ** 1.2 * brightness,
    );
  }
}
