import type { Graphics } from 'pixi.js';
import { mixColor } from './space.ts';
import { SYN_AMBER, SYN_CYAN, SYN_FLARE, SYN_MAGENTA, SYN_WHITE } from './style.ts';

/**
 * The full combo's fireworks: shells climb off the judge line on a trail of embers, slow to a stop, and burst into a
 * ball of stars that spreads, hangs, and falls as it burns out. Everything follows from the time since the full combo
 * and a fixed seed, so every full combo looks the same.
 */

/** How long the whole display lasts, from the full combo to the last star. */
export const FIREWORKS_MS = 3200;

/** The box the fireworks stay inside: `x ± half`, from `top` down to the judge line at `bottom`. */
export interface FireworksArea {
  cx: number;
  half: number;
  top: number;
  bottom: number;
}

export interface FireworkShell {
  /** When it leaves the judge line, and how long it climbs, in ms. */
  launchMs: number;
  climbMs: number;
  /** How long its stars burn, in ms. */
  burnMs: number;
  /** Where it bursts: across the area (-1 to 1) and down it (0 top, 1 judge line). */
  u: number;
  v: number;
  /** The ball's radius, as a share of the area's {@link fireworksUnit}. */
  radius: number;
  stars: number;
  color: number;
  /** The colour of the smaller ball inside. */
  core: number;
  /** How far the stars fall while they burn, as a share of the radius. */
  fall: number;
  /** How much of its path a star's tail covers, in ms. */
  tailMs: number;
}

/** Two pairs either side, then the finale: a large gold willow over the middle whose stars droop as they fall. */
export const FIREWORK_SHELLS: readonly FireworkShell[] = [
  shell(0, -0.38, 0.27, 0.58, SYN_AMBER, SYN_CYAN),
  shell(260, 0.4, 0.2, 0.56, SYN_CYAN, SYN_FLARE),
  shell(620, -0.3, 0.56, 0.5, SYN_MAGENTA, SYN_AMBER),
  shell(820, 0.36, 0.5, 0.54, SYN_AMBER, SYN_MAGENTA),
  {
    ...shell(1120, 0, 0.3, 0.98, SYN_AMBER, SYN_FLARE),
    climbMs: 560,
    burnMs: 1500,
    stars: 220,
    fall: 0.55,
    tailMs: 240,
  },
];

function shell(launchMs: number, u: number, v: number, radius: number, color: number, core: number): FireworkShell {
  return { launchMs, climbMs: 460, burnMs: 1050, u, v, radius, stars: 120, color, core, fall: 0.3, tailMs: 150 };
}

/** The length the balls are sized by: the area's half width, or less where the area is too low for that. */
export function fireworksUnit(area: FireworksArea): number {
  return Math.min(area.half, (area.bottom - area.top) * 0.42);
}

/** Where a shell bursts, kept far enough from the sides and the top for its whole ball to fit. */
export function burstPoint(shell: FireworkShell, area: FireworksArea): { x: number; y: number; radius: number } {
  const radius = fireworksUnit(area) * shell.radius;
  const room = Math.max(0, area.half - radius);
  return {
    x: area.cx + Math.max(-room, Math.min(room, area.half * shell.u)),
    y: Math.max(area.top + radius, area.top + (area.bottom - area.top) * shell.v),
    radius,
  };
}

/** How much of its final spread a ball has at `life` (0 to 1): most of it at once, the rest slowly against the air. */
export function burstSpread(life: number): number {
  const clamped = Math.max(0, Math.min(1, life));
  return (1 - Math.exp(-5 * clamped)) / (1 - Math.exp(-5));
}

/** A star's direction from the burst as seen from the front, and its phase for the flicker. */
interface Star {
  x: number;
  y: number;
  phase: number;
}

const MAX_STARS = Math.max(...FIREWORK_SHELLS.map((entry) => entry.stars));
const STARS = ballStars(77, MAX_STARS);
/** Discs the light around a burst is built from, few enough to draw and enough to hide their edges. */
const FLASH_RINGS = 12;
/** Points of ember in a climbing shell's trail. */
const TRAIL_POINTS = 14;

/** `count` directions spread over a ball, shuffled so that any first part of them still covers the ball evenly. */
function ballStars(seed: number, count: number): Star[] {
  let state = seed >>> 0;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  const stars = Array.from({ length: count }, (_, index) => {
    const y = 1 - (2 * (index + 0.5)) / count;
    const around = index * 2.39996 + next() * 0.25;
    const speed = 0.9 + next() * 0.1;
    return { x: Math.sqrt(1 - y * y) * Math.cos(around) * speed, y: y * speed, phase: next() };
  });
  for (let index = count - 1; index > 0; index -= 1) {
    const other = Math.floor(next() * (index + 1));
    [stars[index], stars[other]] = [stars[other]!, stars[index]!];
  }
  return stars;
}

/**
 * Paints the fireworks `elapsedMs` after the full combo. `amount` thins the stars; `flash` lights the air around each
 * burst.
 */
export function drawFireworks(
  graphics: Graphics,
  elapsedMs: number,
  area: FireworksArea,
  amount: number,
  flash: boolean,
): void {
  for (const entry of FIREWORK_SHELLS) {
    const sinceLaunch = elapsedMs - entry.launchMs;
    if (sinceLaunch < 0) continue;
    const burst = burstPoint(entry, area);
    if (sinceLaunch < entry.climbMs) {
      drawClimb(graphics, sinceLaunch / entry.climbMs, entry, burst, area);
      continue;
    }
    const burnt = sinceLaunch - entry.climbMs;
    if (burnt >= entry.burnMs) continue;
    if (flash) drawFlash(graphics, burnt, entry, burst);
    const count = Math.round(entry.stars * amount);
    drawBall(graphics, burnt, entry, burst, area, count, 1, entry.color);
    drawBall(graphics, burnt, entry, burst, area, Math.round(count * 0.35), 0.45, entry.core);
  }
}

function drawClimb(
  graphics: Graphics,
  t: number,
  entry: FireworkShell,
  burst: { x: number; y: number },
  area: FireworksArea,
): void {
  // Each shell leaves the line a little towards the middle and leans out to where it bursts.
  const fromX = area.cx + (burst.x - area.cx) * 0.7;
  for (let index = TRAIL_POINTS - 1; index >= 0; index -= 1) {
    const at = t - index * 0.022;
    if (at < 0) continue;
    const climb = 1 - (1 - at) * (1 - at);
    const sway = index === 0 ? 0 : Math.sin(at * 40 + index) * index * 0.12;
    const x = fromX + (burst.x - fromX) * climb + sway;
    const y = area.bottom + (burst.y - area.bottom) * climb;
    const fade = 1 - index / TRAIL_POINTS;
    const size = index === 0 ? 3 : 0.8 + 1.4 * fade;
    graphics
      .rect(x - size / 2, y - size / 2, size, size * (index === 0 ? 1 : 2.4))
      .fill({ color: index === 0 ? SYN_WHITE : mixColor(entry.color, SYN_FLARE, 0.5 * fade), alpha: 0.9 * fade });
  }
}

function drawFlash(
  graphics: Graphics,
  burntMs: number,
  entry: FireworkShell,
  burst: { x: number; y: number; radius: number },
): void {
  const light = 1 - burntMs / 260;
  if (light <= 0) return;
  for (let ring = 1; ring <= FLASH_RINGS; ring += 1) {
    graphics
      .circle(burst.x, burst.y, (burst.radius * ring) / FLASH_RINGS)
      .fill({ color: ring === 1 ? SYN_WHITE : entry.color, alpha: 0.05 * light * light });
  }
}

/** One ball of stars, `scale` of the burst's radius: a tapered tail behind each star, then the stars themselves. */
function drawBall(
  graphics: Graphics,
  burntMs: number,
  entry: FireworkShell,
  burst: { x: number; y: number; radius: number },
  area: FireworksArea,
  count: number,
  scale: number,
  color: number,
): void {
  const life = burntMs / entry.burnMs;
  const tailLife = Math.max(0, burntMs - entry.tailMs) / entry.burnMs;
  const reach = burst.radius * scale;
  const spread = burstSpread(life) * reach;
  const tailSpread = burstSpread(tailLife) * reach;
  const drop = entry.fall * burst.radius * life * life;
  const tailDrop = entry.fall * burst.radius * tailLife * tailLife;
  const fade = 1 - Math.max(0, (life - 0.5) / 0.5) ** 1.5;
  // Wider lanes get larger stars, so the ball looks as full there.
  const grow = Math.max(1, Math.min(1.8, fireworksUnit(area) / 110));
  const size = (scale === 1 ? 2.2 : 1.8) * grow * (1 - 0.45 * life);
  const left = area.cx - area.half;
  const right = area.cx + area.half;
  // Towards the end the stars flicker out one by one.
  const flicker = Math.max(0, (life - 0.55) / 0.45);
  const beat = Math.floor(burntMs / 50) * 0.37;
  for (let pass = 0; pass < 2; pass += 1) {
    let drawn = 0;
    for (let index = 0; index < count; index += 1) {
      const star = STARS[index]!;
      if ((star.phase + beat) % 1 < flicker * 0.7) continue;
      const x = burst.x + star.x * spread;
      const y = burst.y + star.y * spread + drop;
      if (x < left || x > right || y < area.top || y > area.bottom) continue;
      drawn += 1;
      if (pass === 1) {
        graphics.rect(x - size / 2, y - size / 2, size, size);
        continue;
      }
      const tailX = burst.x + star.x * tailSpread;
      const tailY = burst.y + star.y * tailSpread + tailDrop;
      const length = Math.hypot(x - tailX, y - tailY) || 1;
      const sideX = (-(y - tailY) / length) * size * 0.4;
      const sideY = ((x - tailX) / length) * size * 0.4;
      graphics.poly([tailX, tailY, x + sideX, y + sideY, x - sideX, y - sideY]);
    }
    // Every star of a ball burns alike, so each pass is one fill.
    if (drawn === 0) return;
    const heat = Math.max(0, 1 - life / 0.18);
    graphics.fill(
      pass === 0
        ? { color, alpha: 0.45 * fade }
        : { color: mixColor(color, SYN_WHITE, 0.35 + 0.65 * heat), alpha: fade },
    );
  }
}
