import type { Graphics } from 'pixi.js';
import { AUDIO_BAND_COUNT, hash01 } from '@be-music/player-skin-sdk';
import { pointLayerFor } from '../pixi-kit/index.ts';
import type { Flock } from './boids.ts';
import { GRAIN_OFFSETS, grainsFor, markPoint, markTrail, MIN_MARK_ALPHA } from './grains.ts';
import { createMantaShape, mantaShapeInto } from './manta.ts';
import {
  createTerrainRow,
  emberColor,
  mixColor,
  particleRiverPointInto,
  scratchProjected,
  terrainRiseAt,
  terrainRowInto,
  type CameraPose,
  type CloudPoint,
  type Projected,
  type RiverOptions,
  type Vec3,
} from './space.ts';
import {
  floorRowStep,
  SPECTRUM_RIDGE_HEIGHT,
  SPECTRUM_WAVE_SPEED,
  spectrumRidge,
  type SpectrumHistory,
} from './spectrum-floor.ts';
import { SYN_CYAN, SYN_MAGENTA, SYN_WHITE, synGlowTexture } from './style.ts';

/**
 * The particle world behind Synesthesia's scenes: the floor of light points, the rivers, the point clouds and the
 * schools of fish. Each call draws one of them from its thousands of particles, every frame, into the point layer of
 * the `Graphics` it is given.
 *
 * The loops keep every number in a local, a typed array or a scratch object, and leave to the callee only what an engine
 * inlines (see grains.ts). What a particle keeps from frame to frame, such as its colour, is worked out once.
 */

/** Where a scene's camera stands and how it projects: the camera's turn, the vanishing point and the focal length. */
export interface FieldView {
  readonly cosYaw: number;
  readonly sinYaw: number;
  readonly cosPitch: number;
  readonly sinPitch: number;
  /** The camera, with the depth it orbits around already in `z`. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Depth of the point the camera turns around, seen from the projection's eye. */
  readonly pivot: number;
  readonly cx: number;
  readonly cy: number;
  readonly focal: number;
}

/** The view from `camera`, turning around a point `orbit` ahead of it, with the vanishing point at `(cx, cy)`. */
export function fieldView(camera: CameraPose, cx: number, cy: number, focal: number, orbit = 0): FieldView {
  return {
    cosYaw: Math.cos(camera.yaw),
    sinYaw: Math.sin(camera.yaw),
    cosPitch: Math.cos(camera.pitch),
    sinPitch: Math.sin(camera.pitch),
    x: camera.x,
    y: camera.y,
    z: camera.z + orbit,
    pivot: focal + orbit,
    cx,
    cy,
    focal,
  };
}

/** Projects `(x, y, z)` into `out` as `projectViewInto` does; false when it is behind the camera. */
export function projectField(out: Projected, view: FieldView, x: number, y: number, z: number): boolean {
  const lx = x - view.x;
  const ly = y - view.y;
  const lz = z - view.z;
  const z1 = lx * view.sinYaw + lz * view.cosYaw;
  const depth = view.pivot + ly * view.sinPitch + z1 * view.cosPitch;
  if (depth <= 1e-3) return false;
  const scale = view.focal / depth;
  out.x = view.cx + (lx * view.cosYaw - lz * view.sinYaw) * scale;
  out.y = view.cy + (ly * view.cosPitch - z1 * view.sinPitch) * scale;
  out.scale = scale;
  return true;
}

/** The part of the stage a field shows in: inside the bounds and outside the hole (a live BGA it must not cover). */
export interface FieldClip {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly holeLeft: number;
  readonly holeTop: number;
  readonly holeRight: number;
  readonly holeBottom: number;
}

/** A clip to the given bounds, less `hole` grown by `margin`. */
export function fieldClip(
  bounds: { left: number; top: number; right: number; bottom: number },
  hole?: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
  margin = 0,
): FieldClip {
  return {
    left: bounds.left,
    top: bounds.top,
    right: bounds.right,
    bottom: bounds.bottom,
    // Without a hole, one that starts past its own end: nothing is inside.
    holeLeft: hole === undefined ? Number.POSITIVE_INFINITY : hole.x - margin,
    holeTop: hole === undefined ? Number.POSITIVE_INFINITY : hole.y - margin,
    holeRight: hole === undefined ? Number.NEGATIVE_INFINITY : hole.x + hole.w + margin,
    holeBottom: hole === undefined ? Number.NEGATIVE_INFINITY : hole.y + hole.h + margin,
  };
}

/** Whether a point at `(x, y)` shows. */
export function insideField(clip: FieldClip, x: number, y: number): boolean {
  if (x < clip.left || x > clip.right || y < clip.top || y > clip.bottom) return false;
  return !inFieldHole(clip, x, y);
}

function inFieldHole(clip: FieldClip, x: number, y: number): boolean {
  return x > clip.holeLeft && x < clip.holeRight && y > clip.holeTop && y < clip.holeBottom;
}

/** Height (world units) of the Perlin-noise ground under the floor's spectrum ridges. */
const FLOOR_GROUND = 10;
/** Screen gap (px) the floor rows' points aim for, so near rows read as continuous waveforms. */
const FLOOR_SCREEN_GAP = 6;

/** A floor of light points: rows `spacing` apart from the viewer to `far`, each `halfWidth` to both sides. */
export interface LightFloor {
  readonly spacing: number;
  readonly far: number;
  readonly halfWidth: number;
  /** How far under the camera's rest height the ground lies. */
  readonly height: number;
  /** How much larger than its base size (0.6 px) the nearest point is. */
  readonly nearSize: number;
}

/** How the floor looks this frame. */
export interface FloorLight {
  /** World units the floor has travelled toward the viewer. */
  distance: number;
  seconds: number;
  /** The recent spectrum the floor's ridges are shaped from (see spectrum-floor.ts). */
  spectrum: SpectrumHistory;
  /** Brightness on top of the points' own. */
  gain: number;
  /** Width of the stage, across which the spectrum is written: bass at the left edge, highs at the right. */
  width: number;
}

const FLOOR_LEVELS = new Float64Array(AUDIO_BAND_COUNT);
const FLOOR_TERRAIN = createTerrainRow();

/**
 * A lattice of light points scrolling toward the viewer. The lattice is the music's spectrum: bass on the left to highs
 * on the right, rising as ridges that leave the viewer and roll out into the distance (see spectrum-floor.ts), over low
 * Perlin-noise ground. This is the skin's densest draw, so a row shares its depth, size, colour and grains, and each
 * point is projected and written inline.
 */
export function drawLightFloor(
  graphics: Graphics,
  floor: LightFloor,
  light: FloorLight,
  view: FieldView,
  clip: FieldClip,
): void {
  const layer = pointLayerFor(graphics);
  const { spacing, far, halfWidth } = floor;
  const { distance, spectrum, width } = light;
  const { cosYaw, sinYaw, cosPitch, sinPitch, pivot, cx, cy, focal } = view;
  const levels = FLOOR_LEVELS;
  const terrain = FLOOR_TERRAIN;
  const lastBand = levels.length - 1;
  const groundY = floor.height - view.y;
  // A silent history (effects off, or a quiet stretch) leaves the floor flat: no point needs its spectrum looked up.
  const { silent } = spectrum;
  for (let z = spacing - (distance % spacing); z < far; z += spacing) {
    const nearness = 1 - z / far;
    const alpha = Math.min(1, (0.12 + 0.7 * nearness * nearness) * light.gain);
    const size = 0.6 + floor.nearSize * nearness * nearness;
    const color = emberColor(0.3 + 0.65 * nearness);
    // The grains of a fully lit point: a point's own light scales their alpha.
    const { count, size: grain } = grainsFor(size, 1);
    const grainAlpha = (size * size * 0.8) / (count * grain * grain);
    const lz = z - view.z;
    terrainRowInto(terrain, z + distance, light.seconds, FLOOR_GROUND);
    if (!silent) spectrum.sampleRow(z / SPECTRUM_WAVE_SPEED, levels);
    // Near rows get more points, so they read as continuous waveforms.
    const step = floorRowStep(z, focal, FLOOR_SCREEN_GAP);
    for (let x = -halfWidth; x <= halfWidth; x += step) {
      const lx = x - view.x;
      const x1 = lx * cosYaw - lz * sinYaw;
      const z1 = lx * sinYaw + lz * cosYaw;
      const level = pivot + z1 * cosPitch;
      // The band follows where the point sits on screen: bass at the left edge, highs at the right.
      const groundDepth = level + groundY * sinPitch;
      if (groundDepth <= 1e-3) continue;
      const groundX = cx + (x1 * focal) / groundDepth;
      if (groundX < clip.left || groundX > clip.right) continue;
      let ridge = 0;
      if (!silent) {
        const across = groundX / width;
        const band = (across < 0 ? 0 : across > 1 ? 1 : across) * lastBand;
        const low = Math.floor(band);
        const from = levels[low]!;
        ridge = spectrumRidge(from + (levels[low < lastBand ? low + 1 : lastBand]! - from) * (band - low));
      }
      const ly = groundY - ridge - terrainRiseAt(terrain, x);
      const depth = level + ly * sinPitch;
      if (depth <= 1e-3) continue;
      const scale = focal / depth;
      const px = cx + x1 * scale;
      const py = cy + (ly * cosPitch - z1 * sinPitch) * scale;
      if (px < clip.left || px > clip.right || py > clip.bottom || inFieldHole(clip, px, py)) continue;
      // Crests catch more light than the valleys.
      const shine = alpha * (1 + (1.4 * ridge) / SPECTRUM_RIDGE_HEIGHT);
      if (shine < MIN_MARK_ALPHA) continue;
      layer.cluster(px, py, GRAIN_OFFSETS, count, size, grain, color, (shine < 1 ? shine : 1) * grainAlpha);
    }
  }
}

/** Fields of a segment waiting in a {@link TRAILS} list: both ends, width, colour and alpha. */
const TRAIL_STRIDE = 7;

/**
 * Segments worked out by one loop and drawn by the next ({@link markTrails}): together they are more than an engine
 * inlines into one loop.
 */
let TRAILS = new Float64Array(TRAIL_STRIDE * 512);

/** The list with room for `count` segments. */
function trailList(count: number): Float64Array {
  if (TRAILS.length < count * TRAIL_STRIDE) TRAILS = new Float64Array(count * TRAIL_STRIDE);
  return TRAILS;
}

/** Draws the first `count` segments of `trails`. */
function markTrails(graphics: Graphics, trails: Float64Array, count: number): void {
  if (count === 0) return;
  const layer = pointLayerFor(graphics);
  for (let at = 0; at < count * TRAIL_STRIDE; at += TRAIL_STRIDE) {
    markTrail(
      layer,
      trails[at]!,
      trails[at + 1]!,
      trails[at + 2]!,
      trails[at + 3]!,
      trails[at + 4]!,
      trails[at + 5]!,
      trails[at + 6]!,
    );
  }
}

/** A river of light: where it lies in the world and how its streaks look. */
export interface LightRiver {
  readonly particles: number;
  /** Height and depth of its middle, and how much deeper it runs per unit across. */
  readonly y: number;
  readonly z: number;
  readonly slope: number;
  /** World length of each streak. */
  readonly streak: number;
  /** How much wider a near streak is than a far one. */
  readonly nearWidth: number;
  /** Each particle's heat (0..1), which sets how bright and wide its streak is, and its colour. */
  readonly heats: Float64Array;
  readonly colors: Uint32Array;
}

/** A {@link LightRiver} whose particles take their heat from `seed` on and their colour from `colorOf`. */
export function lightRiver(
  river: Omit<LightRiver, 'heats' | 'colors'>,
  seed: number,
  colorOf: (heat: number) => number,
): LightRiver {
  const heats = Float64Array.from({ length: river.particles }, (_, index) => hash01(index * 3 + seed));
  return { ...river, heats, colors: Uint32Array.from(heats, colorOf) };
}

const RIVER_POINT: Vec3 = { x: 0, y: 0, z: 0 };
const HEAD = scratchProjected();
const TAIL = scratchProjected();

/**
 * A river of light particles streaming low over the floor, receding diagonally into the distance. Each particle is a
 * short streak along the flow, which `options`, `seconds` and `distance` place as in `particleRiverPointInto`.
 */
export function drawLightRiver(
  graphics: Graphics,
  river: LightRiver,
  flow: { options: RiverOptions; seconds: number; distance?: number },
  alpha: number,
  view: FieldView,
  clip: FieldClip,
): void {
  const { particles, slope, streak, nearWidth, heats, colors } = river;
  const { options, seconds, distance } = flow;
  const local = RIVER_POINT;
  const trails = trailList(particles);
  let at = 0;
  for (let index = 0; index < particles; index += 1) {
    particleRiverPointInto(local, index, seconds, options, distance);
    const { x } = local;
    const y = river.y + local.y;
    const z = river.z + local.z;
    if (!projectField(HEAD, view, x, y, z + x * slope)) continue;
    if (!insideField(clip, HEAD.x, HEAD.y)) continue;
    const tailX = x - streak;
    if (!projectField(TAIL, view, tailX, y, z + tailX * slope)) continue;
    if (inFieldHole(clip, TAIL.x, TAIL.y)) continue;
    const heat = heats[index]!;
    trails[at] = TAIL.x;
    trails[at + 1] = TAIL.y;
    trails[at + 2] = HEAD.x;
    trails[at + 3] = HEAD.y;
    trails[at + 4] = 0.4 + nearWidth * Math.min(1, HEAD.scale) * (0.5 + heat);
    trails[at + 5] = colors[index]!;
    trails[at + 6] = (0.25 + 0.55 * heat) * alpha;
    at += TRAIL_STRIDE;
  }
  markTrails(graphics, trails, at / TRAIL_STRIDE);
}

/** A point-cloud shape ready to draw: `x, y, z, weight` per point, and each point's colour. */
export interface LightCloud {
  readonly points: Float64Array;
  readonly colors: Uint32Array;
}

/** The cloud of `points`, each in the colour `colorOf` gives it. */
export function lightCloud(points: readonly CloudPoint[], colorOf: (point: CloudPoint) => number): LightCloud {
  return {
    points: Float64Array.from(points.flatMap(({ x, y, z, weight }) => [x, y, z, weight])),
    colors: Uint32Array.from(points, colorOf),
  };
}

/** Where a cloud stands: its size, its turn, and its offset in the world. */
export interface CloudTransform {
  scale: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** How a cloud looks. */
export interface CloudStyle {
  alpha: number;
  size: number;
  seconds: number;
  /** 0..1: how much its points flicker over time, so the cloud looks alive. */
  shimmer: number;
  /** Perspective scale at which `size` and `alpha` apply 1:1: set it near the cloud's depth. */
  referenceScale: number;
}

/** Radians the flicker advances from one point to the next, and per second. */
const FLICKER_STEP = 2.39;
const FLICKER_SPEED = 7;
const FLICKER_STEP_COS = Math.cos(FLICKER_STEP);
const FLICKER_STEP_SIN = Math.sin(FLICKER_STEP);

/**
 * Draws each point of `cloud`, scaled, turned and moved by `transform`, as a tiny square: nearer and heavier points are
 * bigger and brighter.
 */
export function drawLightCloud(
  graphics: Graphics,
  cloud: LightCloud,
  transform: CloudTransform,
  style: CloudStyle,
  view: FieldView,
  clip: FieldClip,
): void {
  const { points, colors } = cloud;
  const { shimmer, size, alpha, referenceScale } = style;
  const { cx, cy, focal, cosPitch, sinPitch } = view;
  const layer = pointLayerFor(graphics);
  // The cloud's turn and the camera's are both around the vertical axis, so they add up to one; the camera's pitch
  // follows. That leaves each point one turn, worked out here, instead of two.
  const cosTurn = Math.cos(transform.yaw);
  const sinTurn = Math.sin(transform.yaw);
  const xx = transform.scale * (cosTurn * view.cosYaw + sinTurn * view.sinYaw);
  const xz = transform.scale * (sinTurn * view.cosYaw - cosTurn * view.sinYaw);
  const lx = transform.x - view.x;
  const lz = transform.z - view.z;
  const ox = lx * view.cosYaw - lz * view.sinYaw;
  const oy = transform.y - view.y;
  const oz = lx * view.sinYaw + lz * view.cosYaw;
  // The flicker's sine for point after point, turned on by a fixed angle instead of worked out anew.
  let sin = Math.sin(style.seconds * FLICKER_SPEED);
  let cos = Math.cos(style.seconds * FLICKER_SPEED);
  for (let index = 0, at = 0; index < colors.length; index += 1, at += 4) {
    const flicker = 1 - shimmer * (0.5 + 0.5 * sin);
    const turned = sin * FLICKER_STEP_COS + cos * FLICKER_STEP_SIN;
    cos = cos * FLICKER_STEP_COS - sin * FLICKER_STEP_SIN;
    sin = turned;
    const px = points[at]!;
    const pz = points[at + 2]!;
    const y1 = points[at + 1]! * transform.scale + oy;
    const z1 = pz * xx - px * xz + oz;
    const depth = view.pivot + y1 * sinPitch + z1 * cosPitch;
    if (depth <= 1e-3) continue;
    const scale = focal / depth;
    const x = cx + (px * xx + pz * xz + ox) * scale;
    const y = cy + (y1 * cosPitch - z1 * sinPitch) * scale;
    if (!insideField(clip, x, y)) continue;
    const weight = points[at + 3]!;
    const near = scale / referenceScale;
    const wished = size * (0.5 + weight) * near;
    markPoint(
      layer,
      x,
      y,
      wished < 0.6 ? 0.6 : wished,
      colors[index]!,
      alpha * weight * flicker * (near < 1.4 ? near : 1.4),
    );
  }
}

/** The light a school swims in: ember (with the odd blue fish), electric blue, or magenta. */
export type SchoolPalette = 'ember' | 'blue' | 'magenta';

/** What a school's fish keep from frame to frame, by their number: how hot each is and how far into its wingbeat. */
interface SchoolLook {
  readonly heats: Float64Array;
  readonly phases: Float64Array;
  readonly colors: Uint32Array;
}

const SCHOOL_LOOKS = new Map<SchoolPalette, SchoolLook>();

function schoolColor(palette: SchoolPalette, index: number, heat: number): number {
  if (palette === 'blue') return heat > 0.75 ? SYN_WHITE : SYN_CYAN;
  if (palette === 'magenta') return heat > 0.8 ? 0xffb3d9 : SYN_MAGENTA;
  return index % 7 === 0 ? SYN_CYAN : emberColor(0.55 + 0.4 * heat);
}

/** The look of a school of `count` fish in `palette`. */
function schoolLook(palette: SchoolPalette, count: number): SchoolLook {
  let look = SCHOOL_LOOKS.get(palette);
  if (look === undefined || look.heats.length < count) {
    const heats = Float64Array.from({ length: count }, (_, index) => hash01(index * 5 + 3));
    look = {
      heats,
      // Each fish beats its wings out of step with the rest of the school.
      phases: Float64Array.from({ length: count }, (_, index) => hash01(index * 7 + 1) * Math.PI * 2),
      colors: Uint32Array.from(heats, (heat, index) => schoolColor(palette, index, heat)),
    };
    SCHOOL_LOOKS.set(palette, look);
  }
  return look;
}

/** How a school looks this frame. */
export interface SchoolStyle {
  alpha: number;
  palette: SchoolPalette;
  /** 0..1: how hard the latest kick is flicking every manta up, wings flung wide and white-hot (see stepKick). */
  swell: number;
  /** 0..1: the level of the school's range of the music (bass, mids, or highs); the glow brightens and spreads with it. */
  glowLevel: number;
  /** Scene clock (s) that beats the wings. */
  seconds: number;
}

const FISH_POSITION: Vec3 = { x: 0, y: 0, z: 0 };
const FISH_HEADING: Vec3 = { x: 0, y: 0, z: 0 };
const MANTA = createMantaShape();
/** The outline's points in the world, and on screen: nose, left and right wingtip, tail root, tail end. */
const OUTLINE: readonly Vec3[] = [MANTA.nose, MANTA.leftTip, MANTA.rightTip, MANTA.tailRoot, MANTA.tailEnd];
const OUTLINE_ON_SCREEN: readonly Projected[] = OUTLINE.map(scratchProjected);
/**
 * The outline's edges as pairs of its points: from the nose out to each wingtip, back in to the tail root, and down the
 * tail; and how bright and how wide each is next to the leading edges.
 */
const EDGE_POINTS = new Uint8Array([0, 1, 0, 2, 1, 3, 2, 3, 3, 4]);
const EDGE_LIGHT = new Float64Array([1, 1, 0.55, 0.55, 0.35]);
const EDGE_WIDTH = new Float64Array([1, 1, 0.7, 0.7, 0.5]);

/**
 * Draws a school of boids as mantas of light: a halo, the outline of the wings and the tail, and a hot nose, nearer ones
 * larger and brighter.
 */
export function drawSchool(
  graphics: Graphics,
  flock: Flock,
  style: SchoolStyle,
  view: FieldView,
  clip: FieldClip,
): void {
  const { heats, phases, colors } = schoolLook(style.palette, flock.count);
  const { seconds } = style;
  // On a kick each manta flicks up: wider, harder-beating wings, a thicker outline, flashing white.
  const swell = Math.max(0, Math.min(1, style.swell));
  const girth = 1 + 1.2 * swell;
  // The glow follows the school's range of the music: a faint halo while it is quiet, bright and wide when it is loud,
  // while the kick drives the swell.
  const level = Math.max(0, Math.min(1, style.glowLevel));
  const glowGain = (0.3 + 1.2 * level) * (1 + 0.7 * swell);
  const glowSpread = (1 + 0.4 * level) * (1 + 0.5 * swell);
  const { position: p, velocity: v, count } = flock;
  const halos = pointLayerFor(graphics, synGlowTexture());
  const noses = pointLayerFor(graphics);
  const trails = trailList(count * EDGE_LIGHT.length);
  let at = 0;
  for (let index = 0, axis = 0; index < count; index += 1, axis += 3) {
    FISH_POSITION.x = p[axis]!;
    FISH_POSITION.y = p[axis + 1]!;
    FISH_POSITION.z = p[axis + 2]!;
    if (!projectField(HEAD, view, FISH_POSITION.x, FISH_POSITION.y, FISH_POSITION.z)) continue;
    if (!insideField(clip, HEAD.x, HEAD.y)) continue;
    FISH_HEADING.x = v[axis]!;
    FISH_HEADING.y = v[axis + 1]!;
    FISH_HEADING.z = v[axis + 2]!;
    mantaShapeInto(MANTA, FISH_POSITION, FISH_HEADING, seconds, phases[index]!, swell);
    // The tail's end alone may be behind the camera; that leaves the manta without its tail.
    let shown = 0;
    while (shown < OUTLINE.length) {
      const point = OUTLINE[shown]!;
      if (!projectField(OUTLINE_ON_SCREEN[shown]!, view, point.x, point.y, point.z)) break;
      shown += 1;
    }
    if (shown < 4) continue;
    const near = HEAD.scale * 2.4;
    const nearness = near < 1 ? near : 1;
    const heat = heats[index]!;
    const alpha = style.alpha * (0.35 + 0.65 * nearness) * (1 + 0.8 * swell);
    const lit = swell > 0.01 ? mixColor(colors[index]!, SYN_WHITE, Math.min(1, swell * 1.2)) : colors[index]!;
    // Every manta carries a soft halo, swelling with its range of the music and blooming on a kick.
    const glow = style.alpha * (0.1 + 0.25 * nearness) * glowGain;
    if (glow > 0.004) halos.point(HEAD.x, HEAD.y, (12 + 26 * nearness) * glowSpread, lit, glow);
    const width = (0.8 + 1.4 * nearness) * girth;
    for (let edge = 0; edge < shown; edge += 1, at += TRAIL_STRIDE) {
      const from = OUTLINE_ON_SCREEN[EDGE_POINTS[edge * 2]!]!;
      const to = OUTLINE_ON_SCREEN[EDGE_POINTS[edge * 2 + 1]!]!;
      trails[at] = from.x;
      trails[at + 1] = from.y;
      trails[at + 2] = to.x;
      trails[at + 3] = to.y;
      trails[at + 4] = width * EDGE_WIDTH[edge]!;
      trails[at + 5] = lit;
      trails[at + 6] = alpha * EDGE_LIGHT[edge]!;
    }
    const nose = OUTLINE_ON_SCREEN[0]!;
    markPoint(noses, nose.x, nose.y, (1.2 + 2 * nearness) * girth, heat > 0.8 ? SYN_WHITE : lit, alpha * 1.3);
  }
  markTrails(graphics, trails, at / TRAIL_STRIDE);
}
