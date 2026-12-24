import {
  clampHoldSparkX,
  comboTier,
  effectProfile,
  holdSeed,
  holdSparks,
  resolveLaneRuns,
  stageProgress,
  type BeMusicBomb,
  type BeMusicLaneFrame,
  type BeMusicSkinChoiceSetting,
  type BeMusicSkinSettingValues,
} from '@be-music/player-skin-sdk';
import { Graphics, Texture, type Container, type Sprite } from 'pixi.js';
import { pointLayerFor, type ChildPool, type PixiBombsContext } from '../pixi-kit/index.ts';
import type { FluidField, FluidSample } from './fluid.ts';
import { WELL_MARGIN, type Well } from './layout.ts';
import { playSpaceFor, stirPlaySpace } from './play-space.ts';
import { BURST_SECONDS, moteColor, moteLight, motePositionInto, moteShare, burstMotes, type Mote } from './motes.ts';
import { SPARK_SECONDS, burstSparks, sparkMotionInto, type Spark, type SparkMotion } from './sparks.ts';
import { STAR, LANE_LIGHTS } from './style.ts';
import { bladeTexture, dotTexture, flareTexture, needleTexture } from './textures.ts';

export const BOMB_DURATION_MS = BURST_SECONDS * 1000;

export const JUDGMENT_PARTICLES_SETTING = {
  kind: 'choice',
  id: 'judgmentParticles',
  label: 'Judgment particles',
  options: [
    { value: 'normal', label: '通常' },
    { value: 'more', label: 'マシ' },
    { value: 'most', label: 'マシマシ' },
  ],
  default: 'normal',
} satisfies BeMusicSkinChoiceSetting;

/** How many times the normal burst the player asked for. */
export function particleMultiplier(settings: BeMusicSkinSettingValues | undefined): number {
  switch (settings?.[JUDGMENT_PARTICLES_SETTING.id]) {
    case 'more':
      return 2.5;
    case 'most':
      return 5;
    default:
      return 1;
  }
}

/** Sparks and motes a lone hit throws, what each step of the combo adds, and the most all hits together show. */
const SPARKS = { lone: 34, perTier: 5, budget: 400 } as const;
const MOTES = { lone: 84, perTier: 16, budget: 760 } as const;

const MASKS = new WeakMap<Container, { mask: Graphics; shape: string }>();

/** Keeps the hits inside the lanes, clear of the figures and the monitor. */
function maskToLanes(
  layer: Container,
  lanes: readonly BeMusicLaneFrame[],
  runs: ReturnType<typeof resolveLaneRuns>,
  wells: readonly Well[] = [],
): void {
  let state = MASKS.get(layer);
  if (!state) {
    state = { mask: new Graphics(), shape: '' };
    layer.addChild(state.mask);
    layer.mask = state.mask;
    MASKS.set(layer, state);
  }
  let top = Number.POSITIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const lane of lanes) {
    top = Math.min(top, lane.top);
    bottom = Math.max(bottom, lane.bottom + 48);
  }
  // The light goes as low as the wells do.
  if (wells.length > 0) bottom = Math.max(...wells.map((well) => well.y + well.h));
  // A rebuilt mask is triangulated and uploaded again: only when the lanes have moved.
  const shape = [top, bottom, ...runs.flatMap(({ left, right }) => [left, right])].join();
  if (shape === state.shape) return;
  state.shape = shape;
  state.mask.clear();
  for (const { left, right } of runs) {
    state.mask.rect(left - WELL_MARGIN, top, right - left + 2 * WELL_MARGIN, bottom - top).fill(0xffffff);
  }
}

/** Every hit still alight, and every held lane. */
export function renderChromesthesiaBombs(context: PixiBombsContext): void {
  const { layer, pool, bombs, combo, effects, settings, lanes = [], nowMs } = context;
  const runs = resolveLaneRuns(lanes);
  const { enabled, amount, screenWide } = effectProfile(effects);
  const space = layer ? playSpaceFor(layer) : undefined;
  if (layer && lanes.length > 0) maskToLanes(layer, lanes, runs, space?.wells);
  if (space) stirPlaySpace(space, bombs, lanes, nowMs, amount);
  drawHolds(pool, lanes, nowMs, amount);
  if (!enabled) {
    drawPlainFlashes(pool, bombs);
    return;
  }
  const tier = Math.min(comboTier(combo ?? 0), screenWide ? 4 : 2);
  const multiplier = particleMultiplier(settings);
  const share = ({ lone, perTier, budget }: typeof SPARKS | typeof MOTES): number =>
    moteShare((lone + perTier * tier) * amount * multiplier, bombs.length, budget * multiplier);
  const sparks = share(SPARKS);
  const motes = share(MOTES);
  for (const bomb of bombs) drawHit(pool, bomb, sparks, motes, amount, space?.field.fluid);
}

function sprite(
  pool: ChildPool,
  texture: Texture,
  x: number,
  y: number,
  w: number,
  h: number,
  tint: number,
  alpha: number,
): Sprite {
  const node = pool.acquireSprite();
  node.texture = texture;
  node.anchor.set(0.5);
  node.blendMode = 'add';
  node.width = w;
  node.height = h;
  node.position.set(x, y);
  node.tint = tint;
  node.alpha = alpha;
  return node;
}

interface Burst {
  motes: Mote[];
  sparks: Spark[];
}

const BURSTS = new Map<number, Burst>();
const BURST_LIMIT = 48;

/** The burst with `seed`, holding at least as many sparks and motes as asked for. */
function burstOf(seed: number, sparks: number, motes: number): Burst {
  let burst = BURSTS.get(seed);
  if (!burst) {
    if (BURSTS.size >= BURST_LIMIT) BURSTS.delete(BURSTS.keys().next().value!);
    burst = { motes: [], sparks: [] };
    BURSTS.set(seed, burst);
  }
  burstSparks(seed, sparks, burst.sparks);
  burstMotes(seed, motes, burst.motes);
  return burst;
}

const AT = { x: 0, y: 0 };
const FLOW: FluidSample = { dx: 0, dy: 0, glow: 0, hue: 0 };
const MOTION: SparkMotion = { x: 0, y: 0, vx: 0, vy: 0 };

/** Out fast and settling late, the way a shock front runs. */
const easeOutExpo = (t: number): number => (t >= 1 ? 1 : (1 - 2 ** (-9 * t)) / (1 - 2 ** -9));

/**
 * One hit, over almost before it is seen: a star flashes on the line and is gone, a blade of light cuts out along the
 * line, a shock ring snaps open, and a spray of sparks shoots up and curves back. The dust it leaves drifts off on
 * whatever current passes. Every part has a hard edge and moves fastest on its first frame.
 */
function drawHit(
  pool: ChildPool,
  { channel, kind, x, w, y, elapsedMs, seed, judge }: BeMusicBomb,
  sparkCount: number,
  moteCount: number,
  amount: number,
  fluid: FluidField | undefined,
): void {
  const seconds = elapsedMs / 1000;
  if (!(seconds >= 0) || seconds >= BURST_SECONDS) return;
  const { hue } = LANE_LIGHTS[kind];
  const cx = x + w / 2;
  const cy = y - 2;
  // Narrow lanes burst almost as wide as a key's, so 48 KEY still feels like something was hit.
  const unit = Math.max(20, Math.min(46, w));
  const perfect = judge === 'PERFECT';
  const force = perfect ? 1 : judge === 'GOOD' ? 0.62 : 0.84;

  const flash = 1 - seconds / 0.13;
  if (flash > 0) {
    // Whole on the frame it is hit, at its largest a moment later, and then it closes on itself.
    const size = unit * force * (0.8 + 0.2 * Math.min(1, seconds / 0.03)) * flash ** 0.8;
    sprite(pool, flareTexture(), cx, cy, size * 8.4, size * 6.2, moteColor(hue, 0.08), 1);
    sprite(pool, flareTexture(), cx, cy, size * 4.4, size * 3.6, STAR, 1);
  }
  const cut = seconds / 0.22;
  if (cut < 1) {
    const reach = unit * force * (4 + 9 * easeOutExpo(cut));
    sprite(pool, bladeTexture(), cx, cy, reach, 1 + 7 * (1 - cut) ** 2, moteColor(hue, 0.35), 1);
  }

  const anchor = pool.acquireGraphics();
  anchor.label = `chromesthesia/hit[ch=${channel}]`;
  anchor.blendMode = 'add';
  const shock = stageProgress(elapsedMs, 0, perfect ? 230 : 190);
  if (shock < 1) {
    // It runs out over the line's own plane, so it is seen nearly edge on.
    const reach = unit * force * (1.5 + 3 * easeOutExpo(shock));
    anchor.ellipse(cx, cy, reach, reach * 0.22);
    anchor.stroke({
      color: moteColor(hue, 0.6 * (1 - shock) ** 2),
      width: 0.6 + 1.7 * (1 - shock) ** 2,
      alpha: 1 - shock,
    });
  }

  const { sparks, motes } = burstOf(seed, sparkCount, moteCount);
  const spread = perfect ? 0.16 : 0.07;
  for (let index = 0; index < sparkCount && seconds < SPARK_SECONDS; index += 1) {
    const spark = sparks[index]!;
    const age = seconds / spark.life;
    if (age >= 1) continue;
    const { x: dx, y: dy, vx, vy } = sparkMotionInto(MOTION, spark, seconds);
    // As long as the way it goes while the shutter is open, never reaching back past where it came from.
    const length = Math.min(78, Math.max(5, Math.hypot(vx, vy) * unit * 0.055), 4 + Math.hypot(dx, dy) * unit * force);
    const color = moteColor(hue + spark.tint * spread, 0.9 * Math.max(0, 1 - age * 3.2) + 0.1);
    const node = sprite(
      pool,
      needleTexture(),
      cx + dx * unit * force,
      cy + dy * unit * force,
      length,
      (2.2 + 2.8 * spark.size) * (1 - age ** 2) + 0.6,
      color,
      Math.min(1, (1 - age) * 3),
    );
    // Its head is where it is; the rest trails behind.
    node.anchor.set(0.95, 0.5);
    node.rotation = Math.atan2(vy, vx);
  }

  const dust = pointLayerFor(anchor, dotTexture());
  const glints = pointLayerFor(anchor, flareTexture());
  for (let index = 0; index < moteCount; index += 1) {
    const mote = motes[index]!;
    const age = seconds / mote.life;
    // It comes out of the flash as that closes.
    const alpha = moteLight(mote, age, seconds) * Math.min(1, seconds / 0.07);
    if (alpha < 0.012) continue;
    motePositionInto(AT, mote, seconds);
    let px = cx + AT.x * unit;
    let py = cy + AT.y * unit;
    if (fluid) {
      // The longer it hangs, the more the current has it.
      fluid.sample(px, py, FLOW);
      const carried = Math.min(1, seconds * 3) * 0.8;
      px += FLOW.dx * carried;
      py += FLOW.dy * carried;
    }
    // It leaves white and takes on its colour as it slows.
    const color = moteColor(hue + mote.tint * spread, 0.85 * Math.max(0, 1 - seconds * 6) + 0.12);
    if (mote.size > 0.42) glints.point(px, py, (6 + 8 * mote.size) * (1 - 0.5 * age), color, alpha);
    else dust.point(px, py, (1.9 + 3 * mote.size) * (1 - 0.4 * age), color, alpha);
  }
}

/** Widest a held note's mote is drawn, px: this much of it is kept inside the note. */
const HOLD_MOTE = 4;

/**
 * A held lane burns on the line, a hard bar of light with a blade flickering through it, and gives off dust that streams
 * up through the note. It stays inside the note
 * and under its end, so the moment to let go stays easy to see.
 */
function drawHolds(pool: ChildPool, lanes: readonly BeMusicLaneFrame[], nowMs: number, amount: number): void {
  for (const lane of lanes) {
    if (lane.holding !== true || lane.holdStartedAtMs === undefined) continue;
    const ageMs = nowMs - lane.holdStartedAtMs;
    const { hue } = LANE_LIGHTS[lane.kind];
    const cx = lane.x + lane.w / 2;
    const flicker = 0.5 + 0.5 * Math.sin(ageMs / 34);
    // No thicker than the line, which stays readable under it.
    sprite(pool, Texture.WHITE, cx, lane.bottom - 2, lane.w, 4, moteColor(hue, 0.3), 1);
    sprite(pool, bladeTexture(), cx, lane.bottom - 2, lane.w * (1.5 + 0.4 * flicker), 3 + 2 * flicker, STAR, 1);
    if (amount <= 0) continue;
    const anchor = pool.acquireGraphics();
    anchor.label = `chromesthesia/hold[ch=${lane.channel}]`;
    anchor.blendMode = 'add';
    const dust = pointLayerFor(anchor, dotTexture());
    const rising = holdSparks(ageMs, holdSeed(lane.channel, lane.holdStartedAtMs), lane.w, {
      intervalMs: 24 / amount,
      lifeMs: 760,
      riseSpeed: 0.17,
      maxRise: lane.holdTop === undefined ? undefined : lane.bottom - lane.holdTop - HOLD_MOTE / 2,
    });
    for (const { offsetX, rise, size: grain, alpha } of rising) {
      const diameter = Math.min(HOLD_MOTE, 0.8 + 0.8 * grain);
      // The whole stream bends together, like weed in a current.
      const sway = Math.sin(rise / 16 - ageMs / 190) * lane.w * 0.12;
      const px = clampHoldSparkX(cx + offsetX * 0.8 + sway, diameter, lane.x, lane.w);
      dust.point(px, lane.bottom - rise, diameter, moteColor(hue, 0.25 + 0.6 * alpha), Math.min(1, alpha * 1.3));
    }
  }
}

/** Effects off: a flat flash where the note was, and nothing that moves. */
function drawPlainFlashes(pool: ChildPool, bombs: readonly BeMusicBomb[]): void {
  for (const { x, w, y, kind, elapsedMs } of bombs) {
    const left = 1 - elapsedMs / 180;
    if (left <= 0 || left > 1) continue;
    sprite(pool, Texture.WHITE, x + w / 2, y - 7, w, 14, moteColor(LANE_LIGHTS[kind].hue, 0.6), left);
  }
}
