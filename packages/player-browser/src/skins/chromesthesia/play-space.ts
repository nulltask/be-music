import type { BeMusicBomb, BeMusicLaneFrame } from '@be-music/player-skin-sdk';
import type { Container } from 'pixi.js';
import { LightField } from './light-field.ts';
import { DRIFT_FEEL, stepSpring, type Spring } from './spring.ts';
import { LANE_LIGHTS } from './style.ts';
import { LineWave } from './wave.ts';

/**
 * What one play screen keeps between frames: the space behind everything, and the wave along the line
 * each bank of lanes ends in.
 * The chrome, the lanes and the hits are drawn by separate calls that share nothing but their screen, so it is kept by
 * the screen's root.
 */
export interface PlaySpace {
  readonly field: LightField;
  /** One wave per bank of lanes, left to right. */
  readonly waves: LineWave[];
  /** Where the wells under the lanes end: the hits' light goes no lower. */
  wellBottom: number | undefined;
  nowMs: number | undefined;
  /** Seconds since the last frame, 0 on the first one and across a pause or a seek. */
  dt: number;
  /** The flight's speed, easing after the music. */
  readonly speed: Spring;
  /** The hits already heard: each one stirs the current once. */
  heard: Set<string>;
  /** The last ripple each held lane sent out. */
  readonly held: Map<string, number>;
}

const SPACES = new WeakMap<Container, PlaySpace>();

/** The space of the screen `node` is part of. */
export function playSpaceFor(node: Container): PlaySpace {
  const screen = node.parent ?? node;
  let space = SPACES.get(screen);
  if (!space) {
    space = {
      field: new LightField('play'),
      waves: [],
      wellBottom: undefined,
      nowMs: undefined,
      dt: 0,
      speed: { value: 1, velocity: 0 },
      heard: new Set(),
      held: new Map(),
    };
    SPACES.set(screen, space);
  }
  return space;
}

/** Moves the clock on to `nowMs`. A clock that jumps (a pause, a seek, a restart) moves nothing. */
export function advancePlaySpace(space: PlaySpace, nowMs: number, speed: number): void {
  const elapsed = space.nowMs === undefined ? 0 : (nowMs - space.nowMs) / 1000;
  space.dt = elapsed > 0 && elapsed < 0.5 ? Math.min(0.1, elapsed) : 0;
  space.nowMs = nowMs;
  stepSpring(space.speed, speed, space.dt, DRIFT_FEEL);
}

/** The wave of bank `run`, made on first use. */
export function waveOf(space: PlaySpace, run: number): LineWave {
  return (space.waves[run] ??= new LineWave());
}

/** How hard each judgement strikes. */
const FORCE: Readonly<Record<string, number>> = { PERFECT: 1, GREAT: 0.8, GOOD: 0.55 };
/** Time between two ripples of a held lane, ms. */
const HOLD_RIPPLE_MS = 190;

/**
 * Lets this frame's new hits stir the space: each knocks the line of its bank down under its lane, and sends a ripple of
 * its light through the whole screen. Held lanes keep the line trembling. `amount` is the effects level.
 */
export function stirPlaySpace(
  space: PlaySpace,
  bombs: readonly BeMusicBomb[],
  lanes: readonly BeMusicLaneFrame[],
  runs: readonly { left: number; right: number }[],
  nowMs: number,
  amount: number,
): void {
  const heard = new Set<string>();
  const shake = (x: number, w: number, speed: number): void => {
    const run = runs.findIndex(({ left, right }) => x >= left && x < right);
    if (run < 0) return;
    const { left, right } = runs[run]!;
    waveOf(space, run).hit((x + w / 2 - left) / (right - left), (w * 0.8) / (right - left), speed);
  };
  for (const { channel, seed, kind, x, w, y, judge } of bombs) {
    const key = `${channel}:${seed}`;
    heard.add(key);
    if (amount <= 0 || space.heard.has(key)) continue;
    const force = (FORCE[judge ?? ''] ?? 0.7) * amount;
    const { hue } = LANE_LIGHTS[kind];
    space.field.fluid.splash({ x: x + w / 2, y, radius: 44, push: 560 * force, glow: 0.95 * force, hue });
    shake(x, w, 260 * force);
  }
  space.heard = heard;
  for (const { channel, holding, holdStartedAtMs, x, w } of lanes) {
    if (holding !== true || holdStartedAtMs === undefined || amount <= 0) {
      space.held.delete(channel);
      continue;
    }
    const ripple = Math.floor((nowMs - holdStartedAtMs) / HOLD_RIPPLE_MS);
    if (space.held.get(channel) === ripple) continue;
    space.held.set(channel, ripple);
    shake(x, w, (ripple % 2 === 0 ? 70 : -55) * amount);
  }
}
