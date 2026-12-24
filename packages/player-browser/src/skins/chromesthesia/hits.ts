import {
  clampHoldSparkX,
  comboTier,
  effectProfile,
  holdSeed,
  holdSparks,
  resolveLaneRuns,
  stageProgress,
  easeOutCubic,
  type BeMusicBomb,
  type BeMusicLaneFrame,
  type BeMusicSkinChoiceSetting,
  type BeMusicSkinSettingValues,
} from '@be-music/player-skin-sdk';
import { Graphics, type Container, type Texture } from 'pixi.js';
import { pointLayerFor, type ChildPool, type PixiBombsContext } from '../pixi-kit/index.ts';
import type { FluidField, FluidSample } from './fluid.ts';
import { playSpaceFor, stirPlaySpace } from './play-space.ts';
import { BURST_SECONDS, moteColor, moteLight, motePositionInto, moteShare, burstMotes, type Mote } from './motes.ts';
import { STAR, LANE_LIGHTS } from './style.ts';
import { lightTexture, ringTexture, shaftTexture, starTexture } from './textures.ts';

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

/** Motes a lone hit throws, what each step of the combo adds, and the most all hits together show. */
const MOTES = 130;
const MOTES_PER_TIER = 22;
const MOTE_BUDGET = 900;

const MASKS = new WeakMap<Container, { mask: Graphics; shape: string }>();

/** Keeps the hits inside the lanes, clear of the figures and the monitor. */
function maskToLanes(
  layer: Container,
  lanes: readonly BeMusicLaneFrame[],
  runs: ReturnType<typeof resolveLaneRuns>,
  wellBottom: number | undefined,
): void {
  let state = MASKS.get(layer);
  if (!state) {
    state = { mask: new Graphics(), shape: '' };
    layer.addChild(state.mask);
    layer.mask = state.mask;
    MASKS.set(layer, state);
  }
  let top = Number.POSITIVE_INFINITY;
  let bottom = wellBottom ?? Number.NEGATIVE_INFINITY;
  for (const lane of lanes) {
    top = Math.min(top, lane.top);
    if (wellBottom === undefined) bottom = Math.max(bottom, lane.bottom + 48);
  }
  // A rebuilt mask is triangulated and uploaded again: only when the lanes have moved.
  const shape = [top, bottom, ...runs.flatMap(({ left, right }) => [left, right])].join();
  if (shape === state.shape) return;
  state.shape = shape;
  state.mask.clear();
  for (const { left, right } of runs) {
    state.mask.rect(left - 4, top, right - left + 8, bottom - top).fill(0xffffff);
  }
}

/** Every hit still alight, and the glow of every held lane. */
export function renderChromesthesiaBombs(context: PixiBombsContext): void {
  const { layer, pool, bombs, combo, effects, settings, lanes = [], nowMs } = context;
  const runs = resolveLaneRuns(lanes);
  const { enabled, amount, screenWide } = effectProfile(effects);
  const space = layer ? playSpaceFor(layer) : undefined;
  if (layer && lanes.length > 0) maskToLanes(layer, lanes, runs, space?.wellBottom);
  if (space) stirPlaySpace(space, bombs, lanes, runs, nowMs, amount);
  drawHolds(pool, lanes, nowMs, amount);
  if (!enabled) {
    drawPlainFlashes(pool, bombs);
    return;
  }
  const tier = Math.min(comboTier(combo ?? 0), screenWide ? 4 : 2);
  const multiplier = particleMultiplier(settings);
  const count = moteShare(
    (MOTES + MOTES_PER_TIER * tier) * amount * multiplier,
    bombs.length,
    MOTE_BUDGET * multiplier,
  );
  // Overlapping hits share the white of their flashes, so a storm of them keeps its colours.
  const crowd = 1 / Math.sqrt(Math.max(1, bombs.length / 2));
  for (const bomb of bombs) drawHit(pool, bomb, count, crowd, amount, space?.field.fluid);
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
): void {
  const node = pool.acquireSprite();
  node.texture = texture;
  node.anchor.set(0.5);
  node.blendMode = 'add';
  node.width = w;
  node.height = h;
  node.position.set(x, y);
  node.tint = tint;
  node.alpha = alpha;
}

const BURSTS = new Map<number, Mote[]>();
const BURST_LIMIT = 48;

function motesOf(seed: number, count: number): Mote[] {
  let motes = BURSTS.get(seed);
  if (!motes) {
    if (BURSTS.size >= BURST_LIMIT) BURSTS.delete(BURSTS.keys().next().value!);
    motes = [];
    BURSTS.set(seed, motes);
  }
  return burstMotes(seed, count, motes);
}

const AT = { x: 0, y: 0 };
const FLOW: FluidSample = { dx: 0, dy: 0, glow: 0, hue: 0 };

/**
 * One hit: a star goes off. A front of light runs out from it, a shaft stands up in the lane, and the dust it throws
 * hangs there, carried by whatever current passes.
 */
function drawHit(
  pool: ChildPool,
  { channel, kind, x, w, y, elapsedMs, seed, judge }: BeMusicBomb,
  count: number,
  crowd: number,
  amount: number,
  fluid: FluidField | undefined,
): void {
  const seconds = elapsedMs / 1000;
  if (!(seconds >= 0) || seconds >= BURST_SECONDS) return;
  const { hue, glow } = LANE_LIGHTS[kind];
  const cx = x + w / 2;
  const cy = y - 2;
  // Narrow lanes burst almost as wide as a key's, so 48 KEY still feels like something was hit.
  const unit = Math.max(17, Math.min(44, w));
  const perfect = judge === 'PERFECT';

  const flash = Math.max(0, 1 - seconds / 0.2) ** 2;
  if (flash > 0) {
    const size = unit * (2.7 + 9 * seconds);
    sprite(pool, lightTexture(), cx, cy, size * 1.3, size, moteColor(hue, 0.6), flash * crowd);
  }
  const shaft = Math.max(0, 1 - seconds / 0.3) ** 1.6;
  if (shaft > 0) {
    const height = unit * 4.4 * easeOutCubic(Math.min(1, seconds / 0.09));
    sprite(pool, shaftTexture(), cx, cy - height / 2, w, height, glow, 0.6 * shaft * crowd);
  }
  const fronts = perfect && amount >= 1 ? 2 : 1;
  for (let front = 0; front < fronts; front += 1) {
    const age = stageProgress(elapsedMs, front * 60, 300 + front * 90);
    if (age <= 0 || age >= 1) continue;
    const width = unit * (0.7 + (2.6 + 1.3 * front) * easeOutCubic(age));
    const tint = moteColor(hue + front * 0.1, 0.35);
    sprite(pool, ringTexture(), cx, cy, width, width, tint, (1 - age) ** 2 * (0.7 - 0.25 * front) * crowd);
  }

  const anchor = pool.acquireGraphics();
  anchor.label = `chromesthesia/hit[ch=${channel}]`;
  anchor.blendMode = 'add';
  const fine = pointLayerFor(anchor, lightTexture());
  const stars = pointLayerFor(anchor, starTexture());
  const motes = motesOf(seed, count);
  const spread = perfect ? 0.2 : 0.09;
  for (let index = 0; index < count; index += 1) {
    const mote = motes[index]!;
    const age = seconds / mote.life;
    const alpha = moteLight(mote, age, seconds);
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
    const color = moteColor(hue + mote.tint * spread, 0.85 * Math.max(0, 1 - seconds * 5) + 0.12);
    if (mote.size > 0.42) stars.point(px, py, (9 + 15 * mote.size) * (1 - 0.4 * age), color, alpha);
    else fine.point(px, py, (2.6 + 9 * mote.size) * (1 - 0.45 * age), color, alpha);
  }
}

/** Width (px) of a held note's mote where it can be seen: this much of it is kept inside the note. */
const HOLD_MOTE = 6;

/**
 * A held lane glows on the line, breathing, and gives off dust that streams up through the note. It stays inside the note
 * and under its end, so the moment to let go stays easy to see.
 */
function drawHolds(pool: ChildPool, lanes: readonly BeMusicLaneFrame[], nowMs: number, amount: number): void {
  for (const lane of lanes) {
    if (lane.holding !== true || lane.holdStartedAtMs === undefined) continue;
    const ageMs = nowMs - lane.holdStartedAtMs;
    const { glow, hue } = LANE_LIGHTS[lane.kind];
    const cx = lane.x + lane.w / 2;
    const breath = 0.72 + 0.2 * Math.sin(ageMs / 95);
    const size = Math.max(16, lane.w);
    sprite(pool, lightTexture(), cx, lane.bottom - 2, size * 2.6, size * 1.9, glow, breath);
    sprite(pool, lightTexture(), cx, lane.bottom - 2, size * 1.4, size * 0.8, STAR, breath * 0.7);
    if (amount <= 0) continue;
    const anchor = pool.acquireGraphics();
    anchor.label = `chromesthesia/hold[ch=${lane.channel}]`;
    anchor.blendMode = 'add';
    const fine = pointLayerFor(anchor, lightTexture());
    const rising = holdSparks(ageMs, holdSeed(lane.channel, lane.holdStartedAtMs), lane.w, {
      intervalMs: 24 / amount,
      lifeMs: 760,
      riseSpeed: 0.17,
      maxRise: lane.holdTop === undefined ? undefined : lane.bottom - lane.holdTop - HOLD_MOTE / 2,
    });
    for (const { offsetX, rise, size: grain, alpha } of rising) {
      const diameter = 2 + 1.8 * grain;
      // The whole stream bends together, like weed in a current.
      const sway = Math.sin(rise / 16 - ageMs / 190) * lane.w * 0.12;
      const px = clampHoldSparkX(cx + offsetX * 0.8 + sway, Math.min(diameter, HOLD_MOTE), lane.x, lane.w);
      fine.point(px, lane.bottom - rise, diameter * 2.2, moteColor(hue, 0.25 + 0.6 * alpha), Math.min(1, alpha * 1.3));
    }
  }
}

/** Effects off: a small glow where the note was, and nothing that moves. */
function drawPlainFlashes(pool: ChildPool, bombs: readonly BeMusicBomb[]): void {
  for (const { x, w, y, kind, elapsedMs } of bombs) {
    const left = 1 - elapsedMs / 180;
    if (left <= 0 || left > 1) continue;
    const size = Math.max(14, w) * 2;
    sprite(pool, lightTexture(), x + w / 2, y - 3, size, size, LANE_LIGHTS[kind].glow, 0.85 * left);
  }
}
