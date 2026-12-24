import {
  comboTier,
  effectProfile,
  resolveLaneRuns,
  stageProgress,
  type BeMusicBomb,
  type BeMusicLaneFrame,
  type BeMusicSkinChoiceSetting,
  type BeMusicSkinSettingValues,
} from '@be-music/player-skin-sdk';
import { Graphics, Texture, type Container, type Sprite } from 'pixi.js';
import type { ChildPool, PixiBombsContext } from '../pixi-kit/index.ts';
import { pointColor } from './color.ts';
import { WELL_MARGIN, type Well } from './layout.ts';
import { playSpaceFor, stirPlaySpace } from './play-space.ts';
import { SPARK_SECONDS, burstSparks, sparkMotionInto, sparkShare, type Spark, type SparkMotion } from './sparks.ts';
import { STAR, LANE_LIGHTS } from './style.ts';
import { bladeTexture, needleTexture } from './textures.ts';

export const BOMB_DURATION_MS = SPARK_SECONDS * 1000;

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

/** Sparks a lone hit throws, what each step of the combo adds, and the most all hits together show. */
const SPARKS = { lone: 46, perTier: 7, budget: 520 } as const;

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
  drawHolds(pool, lanes, nowMs);
  if (!enabled) {
    drawPlainFlashes(pool, bombs);
    return;
  }
  const tier = Math.min(comboTier(combo ?? 0), screenWide ? 4 : 2);
  const multiplier = particleMultiplier(settings);
  const wanted = (SPARKS.lone + SPARKS.perTier * tier) * amount * multiplier;
  const sparks = sparkShare(wanted, bombs.length, SPARKS.budget * multiplier);
  for (const bomb of bombs) drawHit(pool, bomb, sparks);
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

const BURSTS = new Map<number, Spark[]>();
const BURST_LIMIT = 48;

/** The burst with `seed`, holding at least as many sparks as asked for. */
function burstOf(seed: number, count: number): Spark[] {
  let sparks = BURSTS.get(seed);
  if (!sparks) {
    if (BURSTS.size >= BURST_LIMIT) BURSTS.delete(BURSTS.keys().next().value!);
    sparks = [];
    BURSTS.set(seed, sparks);
  }
  return burstSparks(seed, count, sparks);
}

const MOTION: SparkMotion = { x: 0, y: 0, vx: 0, vy: 0 };

/** Out fast and settling late, the way a shock front runs. */
const easeOutExpo = (t: number): number => (t >= 1 ? 1 : (1 - 2 ** (-9 * t)) / (1 - 2 ** -9));

/**
 * One hit, over almost before it is seen: a blade of light cuts out along the line, a shock ring snaps open, and a spray
 * of sparks shoots up and curves back. Every part has a hard edge and moves fastest on its first frame, and nothing
 * lingers in the lanes.
 */
function drawHit(
  pool: ChildPool,
  { channel, kind, x, w, y, elapsedMs, seed, judge }: BeMusicBomb,
  sparkCount: number,
): void {
  const seconds = elapsedMs / 1000;
  if (!(seconds >= 0) || seconds >= SPARK_SECONDS) return;
  const { hue } = LANE_LIGHTS[kind];
  const cx = x + w / 2;
  const cy = y - 2;
  // Narrow lanes burst almost as wide as a key's, so 48 KEY still feels like something was hit.
  const unit = Math.max(20, Math.min(46, w));
  const perfect = judge === 'PERFECT';
  const force = perfect ? 1 : judge === 'GOOD' ? 0.62 : 0.84;

  const cut = seconds / 0.22;
  if (cut < 1) {
    const reach = unit * force * (4 + 9 * easeOutExpo(cut));
    sprite(pool, bladeTexture(), cx, cy, reach, 1 + 7 * (1 - cut) ** 2, pointColor(hue, 0.35), 1);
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
      color: pointColor(hue, 0.6 * (1 - shock) ** 2),
      width: 0.6 + 1.7 * (1 - shock) ** 2,
      alpha: 1 - shock,
    });
  }

  const sparks = burstOf(seed, sparkCount);
  const spread = perfect ? 0.16 : 0.07;
  for (let index = 0; index < sparkCount; index += 1) {
    const spark = sparks[index]!;
    const age = seconds / spark.life;
    if (age >= 1) continue;
    const { x: dx, y: dy, vx, vy } = sparkMotionInto(MOTION, spark, seconds);
    // As long as the way it goes while the shutter is open, never reaching back past where it came from.
    const length = Math.min(78, Math.max(5, Math.hypot(vx, vy) * unit * 0.055), 4 + Math.hypot(dx, dy) * unit * force);
    const color = pointColor(hue + spark.tint * spread, 0.9 * Math.max(0, 1 - age * 3.2) + 0.1);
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
}

/** A held lane burns on the line: a hard bar of light with a blade flickering through it. */
function drawHolds(pool: ChildPool, lanes: readonly BeMusicLaneFrame[], nowMs: number): void {
  for (const lane of lanes) {
    if (lane.holding !== true || lane.holdStartedAtMs === undefined) continue;
    const ageMs = nowMs - lane.holdStartedAtMs;
    const { hue } = LANE_LIGHTS[lane.kind];
    const cx = lane.x + lane.w / 2;
    const flicker = 0.5 + 0.5 * Math.sin(ageMs / 34);
    // No thicker than the line, which stays readable under it.
    sprite(pool, Texture.WHITE, cx, lane.bottom - 2, lane.w, 4, pointColor(hue, 0.3), 1);
    sprite(pool, bladeTexture(), cx, lane.bottom - 2, lane.w * (1.5 + 0.4 * flicker), 3 + 2 * flicker, STAR, 1);
  }
}

/** Effects off: a flat flash where the note was, and nothing that moves. */
function drawPlainFlashes(pool: ChildPool, bombs: readonly BeMusicBomb[]): void {
  for (const { x, w, y, kind, elapsedMs } of bombs) {
    const left = 1 - elapsedMs / 180;
    if (left <= 0 || left > 1) continue;
    sprite(pool, Texture.WHITE, x + w / 2, y - 7, w, 14, pointColor(LANE_LIGHTS[kind].hue, 0.6), left);
  }
}
