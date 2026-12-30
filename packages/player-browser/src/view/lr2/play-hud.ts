import type { Texture } from 'pixi.js';
import {
  computeBeatorajaGaugeAnimation,
  pickBeatorajaGaugeNode,
  type BeatorajaGaugeState,
} from '@be-music/skin-beatoraja';
import type {
  LR2BeatorajaDigits,
  LR2BeatorajaGauge,
  LR2DestinationRect,
  LR2GrooveGaugeElement,
  LR2JudgeElements,
  LR2NumberAlignment,
  LR2Skin,
} from '@be-music/skin-lr2';
import { gaugePercent } from '@be-music/player-engine/ruleset';
import type { PlayerGaugeSummary } from '@be-music/player-engine/signals';
import { LR2_LANE_TIMER_BANK_SIZE, LR2_TIMER } from '@be-music/skin-lr2/ids';
import {
  applyDestinationToSprite,
  createCroppedTexture,
  filterLR2Texture,
  normalizeRect,
  resolveSourceCell,
  type SpriteSink,
} from '../../skin/lr2/render.ts';

/**
 * The key of the plate LR2 draws for a judgment (its `judge_draw`, 0-5): a POOR for a press no note was near is the
 * empty POOR's own plate.
 */
export function resolveJudgeSkinKind(judge: string, emptyPoor = false): keyof LR2JudgeElements | undefined {
  switch (judge) {
    case 'PERFECT':
      return 'perfect';
    case 'GREAT':
      return 'great';
    case 'GOOD':
      return 'good';
    case 'BAD':
      return 'bad';
    case 'POOR':
      return emptyPoor ? 'emptyPoor' : 'poor';
    default:
      return undefined;
  }
}

/**
 * How far a judge plate and its combo stand from their destinations (OpenLR2 `AddDrawingBuffer_JudgeCombo`), with the
 * combo's digits each `digitWidth` wide. The plate moves left by half the combo, so the two stay centred together, and
 * the combo moves with it. A `noShift` plate stays where it is, and the combo is centred on its own destination.
 * Without a combo the plate stays too.
 */
export function layoutLR2Judge(
  combo: number,
  digitWidth: number,
  noShift: boolean,
): { readonly plate: number; readonly combo: number } {
  const digits = combo > 0 ? Math.trunc(combo).toString().length : 0;
  if (digits === 0) return NOT_MOVED;
  if (noShift) return { plate: 0, combo: -((digits - 1) * digitWidth) / 2 };
  const shift = -(digits * digitWidth) / 2;
  return { plate: shift, combo: shift };
}

const NOT_MOVED = { plate: 0, combo: 0 } as const;

/**
 * {@link layoutLR2Judge} for a skin of beatoraja's dialect (`SkinJudge`): the combo's field, `places` digits wide, is
 * centred on its destination, and only the plate moves, by half the digits shown. The combo's own layout
 * (`layoutBeatorajaNumber`) then centres the digits in the field.
 */
export function layoutBeatorajaJudge(
  combo: number,
  digitWidth: number,
  digits: Pick<LR2BeatorajaDigits, 'places' | 'space'>,
  alignment: LR2NumberAlignment,
  noShift: boolean,
): { readonly plate: number; readonly combo: number } {
  const count = combo > 0 ? Math.min(Math.trunc(combo).toString().length, digits.places) : 0;
  if (count === 0) return NOT_MOVED;
  return {
    plate: noShift ? 0 : -(count * (digitWidth + digits.space)) / 2,
    combo: alignment === 'center' ? -(digits.places * digitWidth) / 2 : 0,
  };
}

/** LR2 groove gauge is drawn as 50 beads (2 % each). */
export const LR2_GROOVE_GAUGE_UNITS = 50;
/** GROOVE / EASY clear border — beads at or above this percentage render in the green cell. */
export const LR2_GROOVE_GAUGE_CLEAR_ZONE_PERCENT = 80;

export interface GrooveGaugeBead {
  unitIndex: number;
  /** Offset within the SRC's 4-cell frame: 0 = lit-red, 1 = lit-green, 2 = unlit-red, 3 = unlit-green. */
  cellOffset: number;
}

/**
 * Resolves the per-bead cell selection for the LR2 groove gauge (OpenLR2 `AddDrawingBuffer_Gauge`), from LR2's own cell
 * order (`表赤,表緑,裏赤,裏緑` = lit-red, lit-green, unlit-red, unlit-green; see the LR2 default 7K skin comment in
 * `7keys/7_LL0.csv`).
 *
 * - One bead per whole 2 % of the gauge is lit. The last lit bead stays on, while the up to two before it go out and
 *   come back: `flicker` (0-2, {@link resolveLR2GaugeFlicker}) says how many are out.
 * - For GROOVE / EASY, the beads below the 80 % clear border are green, and those at or above it red.
 * - A survival gauge (HARD / DEATH) and the gauge of a course have no clear border: the whole bar is red.
 *
 * Pure function (no Pixi binding) so the cell-selection logic is unit-tested directly.
 */
export function resolveGrooveGaugeBeads(
  percent: number,
  options: { survivalGauge?: boolean; flicker?: number } = {},
): readonly GrooveGaugeBead[] {
  const clampedPercent = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const units = Math.trunc((clampedPercent / 100) * LR2_GROOVE_GAUGE_UNITS);
  const flicker = options.flicker ?? 0;
  // The gauge redraws every frame but has only a few hundred states: each list is built once and shared.
  const key = (units * 3 + flicker) * 2 + (options.survivalGauge ? 1 : 0);
  let beads = GROOVE_GAUGE_BEADS.get(key);
  if (beads === undefined) {
    beads = buildGrooveGaugeBeads(units, flicker, options.survivalGauge === true);
    GROOVE_GAUGE_BEADS.set(key, beads);
  }
  return beads;
}

const GROOVE_GAUGE_BEADS = new Map<number, readonly GrooveGaugeBead[]>();

function buildGrooveGaugeBeads(units: number, flicker: number, survivalGauge: boolean): readonly GrooveGaugeBead[] {
  const clearZoneUnit = Math.round((LR2_GROOVE_GAUGE_CLEAR_ZONE_PERCENT / 100) * LR2_GROOVE_GAUGE_UNITS);
  const beads: GrooveGaugeBead[] = [];
  // LR2 numbers the beads from 1, and its red ones start with number 40.
  for (let bead = 1; bead <= LR2_GROOVE_GAUGE_UNITS; bead += 1) {
    const isLit = bead <= units && (bead < units - flicker || bead === units || bead === 1);
    const isGreen = !survivalGauge && bead < clearZoneUnit;
    beads.push(Object.freeze({ unitIndex: bead - 1, cellOffset: (isLit ? 0 : 2) + (isGreen ? 1 : 0) }));
  }
  return Object.freeze(beads);
}

/**
 * How many of the beads before the gauge's last one are out at `clockMs` (0-2). LR2 draws a random number each frame;
 * this gives one per 60th of a second that depends on the clock alone, so a replay draws the same gauge.
 */
export function resolveLR2GaugeFlicker(clockMs: number): number {
  let hash = Math.trunc((clockMs * 60) / 1000) | 0;
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  hash = Math.imul(hash ^ (hash >>> 12), 0x297a2d39);
  return ((hash ^ (hash >>> 15)) >>> 0) % 3;
}

/** The beads' debug labels, by `cellIndex * LR2_GROOVE_GAUGE_UNITS + unitIndex`, made once each. */
const BEAD_LABELS = new Map<number, string>();

function beadLabel(unitIndex: number, frameIndex: number, cellIndex: number): string {
  const key = cellIndex * LR2_GROOVE_GAUGE_UNITS + unitIndex;
  let label = BEAD_LABELS.get(key);
  if (label === undefined) {
    label = `gauge-bead[idx=${unitIndex},frame=${frameIndex},cell=${cellIndex}]`;
    BEAD_LABELS.set(key, label);
  }
  return label;
}

/**
 * Draws the groove gauge's 50 beads, each a step of `addX` / `addY` from the one before. A source of `divx × divy`
 * cells holds `divx × divy / 4` frames of the four cells of {@link resolveGrooveGaugeBeads}, played through once per
 * `cycle`.
 */
export function renderGrooveGaugeElement(
  sink: SpriteSink,
  gauge: LR2GrooveGaugeElement,
  /** The gauge as the engine gives it: the beads show its percentage of its maximum. */
  gaugeState: Pick<PlayerGaugeSummary, 'current' | 'max'>,
  textures: ReadonlyMap<string, Texture>,
  dst: LR2DestinationRect,
  options: { survivalGauge?: boolean; flicker?: number; elapsedMs?: number } = {},
): void {
  if (dst.w === 0 || dst.h === 0) {
    return;
  }
  const baseTexture = textures.get(gauge.source.imagePath);
  if (!baseTexture) {
    return;
  }
  const totalCells = gauge.source.divx * gauge.source.divy;
  if (totalCells < 4) {
    return;
  }
  const frames = Math.trunc(totalCells / 4);
  const { cycle } = gauge.source;
  const elapsed = Math.max(0, Math.trunc(options.elapsedMs ?? 0));
  const frameIndex = cycle > 0 ? Math.trunc((frames * (elapsed % cycle)) / cycle) : 0;
  const beads = resolveGrooveGaugeBeads(gaugePercent(gaugeState), options);
  const size = normalizeRect(dst);
  let previousCell = -1;
  let cellTexture: Texture | undefined;
  for (const { unitIndex, cellOffset } of beads) {
    const cellIndex = frameIndex * 4 + cellOffset;
    // Adjacent beads in a lit or unlit run all use the same crop.
    if (cellIndex !== previousCell) {
      previousCell = cellIndex;
      cellTexture = createCroppedTexture(baseTexture, resolveSourceCell(gauge.source, cellIndex, baseTexture));
    }
    if (!cellTexture) {
      continue;
    }
    const sprite = sink.acquireSprite();
    sprite.texture = filterLR2Texture(cellTexture, dst);
    sprite.label = beadLabel(unitIndex, frameIndex, cellIndex);
    sprite.position.set(size.x + gauge.addX * unitIndex, size.y + gauge.addY * unitIndex);
    sprite.width = size.w;
    sprite.height = size.h;
    applyDestinationToSprite(sprite, dst);
  }
}

/** How many parts beatoraja measures an `addX` / `addY` gauge by, whatever number it draws it in. */
const BEATORAJA_GAUGE_STEP_PARTS = 50;

/** One part of a beatoraja gauge: its cell on the sheet, its rectangle, and the glow over the last lit part. */
export interface BeatorajaGaugePart {
  readonly cell: number;
  readonly glowCell?: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * The parts of a gauge on a skin of beatoraja's dialect (`SkinGauge`). The gauge is `addX * 50` wide (to the left of
 * its destination for a negative step) or as wide as the destination without a step, and `parts` share that width.
 * `clockMs` runs the animation, `elapsedMs` the frames of the sheet.
 */
export function layoutBeatorajaGauge(
  element: Pick<LR2GrooveGaugeElement, 'source' | 'addX' | 'addY'>,
  gauge: LR2BeatorajaGauge,
  state: BeatorajaGaugeState,
  dst: Pick<LR2DestinationRect, 'x' | 'y' | 'w' | 'h'>,
  clock: { readonly elapsedMs: number; readonly clockMs: number },
): BeatorajaGaugePart[] {
  const { source, addX, addY } = element;
  const picker = { ...gauge, id: '', cycle: gauge.cycleMs, starttime: 0, endtime: 0, ifCodes: [] };
  const animation = computeBeatorajaGaugeAnimation(picker, clock.clockMs);
  const frames = Math.trunc((source.divx * source.divy) / gauge.frameCells);
  const elapsed = Math.max(0, Math.trunc(clock.elapsedMs));
  const frame = source.cycle > 0 ? Math.trunc((frames * (elapsed % source.cycle)) / source.cycle) : 0;
  const width = Math.abs(addX) >= 1 ? addX * BEATORAJA_GAUGE_STEP_PARTS : dst.w;
  const h = Math.abs(addY) >= 1 ? addY * BEATORAJA_GAUGE_STEP_PARTS : dst.h;
  const step = width / gauge.parts;
  const left = dst.x - (addX < 0 ? addX : 0);
  const parts: BeatorajaGaugePart[] = [];
  for (let index = 0; index < gauge.parts; index += 1) {
    const picked = pickBeatorajaGaugeNode(picker, index, state, animation);
    if (picked === undefined) continue;
    const base = frame * gauge.frameCells;
    parts.push({
      cell: base + Number(picked.nodeId),
      ...(picked.flickerOverlayId !== undefined ? { glowCell: base + Number(picked.flickerOverlayId) } : {}),
      ...normalizeRect({ x: left + step * index, y: dst.y, w: step, h }),
    });
  }
  return parts;
}

/** How opaque the glow of a flickering gauge is: it comes and goes once every `cycleMs`. */
export function resolveBeatorajaGaugeGlow(clockMs: number, cycleMs: number): number {
  if (cycleMs <= 2) return 1;
  const phase = Math.max(0, Math.trunc(clockMs)) % cycleMs;
  const half = cycleMs / 2;
  const level = phase < half ? phase : cycleMs - 1 - phase;
  return Math.max(0, Math.min(1, level / (half - 1)));
}

/** Draws the gauge of a skin of beatoraja's dialect ({@link layoutBeatorajaGauge}). */
export function renderBeatorajaGaugeElement(
  sink: SpriteSink,
  element: LR2GrooveGaugeElement,
  gauge: LR2BeatorajaGauge,
  state: BeatorajaGaugeState,
  textures: ReadonlyMap<string, Texture>,
  dst: LR2DestinationRect,
  clock: { readonly elapsedMs: number; readonly clockMs: number },
): void {
  const baseTexture = textures.get(element.source.imagePath);
  if (!baseTexture) return;
  const draw = (cell: number, part: BeatorajaGaugePart, look: LR2DestinationRect): void => {
    const texture = createCroppedTexture(baseTexture, resolveSourceCell(element.source, cell, baseTexture));
    if (!texture || part.w === 0 || part.h === 0) return;
    const sprite = sink.acquireSprite();
    sprite.texture = filterLR2Texture(texture, look);
    sprite.label = `gauge-part[cell=${cell}]`;
    sprite.position.set(part.x, part.y);
    sprite.width = part.w;
    sprite.height = part.h;
    applyDestinationToSprite(sprite, look);
  };
  for (const part of layoutBeatorajaGauge(element, gauge, state, dst, clock)) {
    draw(part.cell, part, dst);
    if (part.glowCell !== undefined) {
      const glow = dst.alpha * resolveBeatorajaGaugeGlow(clock.clockMs, gauge.cycleMs);
      draw(part.glowCell, part, { ...dst, alpha: glow });
    }
  }
}

/**
 * Walks the skin's elements and returns the longest keyframe `time` (in ms) attached to each LR2 key-on timer
 * (100..117). The value is used as the lane-laser release fade duration so the decay matches the skin's authored
 * animation length instead of a hard- coded fallback. Timers without any element default to the caller's fallback
 * (typically `KEY_ON_FADE_OUT_MS`).
 */
export function computeKeyOnFadeDurationsMs(skin: LR2Skin): Map<number, number> {
  // Through 2P key 7.
  return collectMaxKeyframeTimePerTimer(skin, LR2_TIMER.KEY_ON_1P, LR2_TIMER.KEY_ON_2P + 7);
}

/**
 * Walks the skin's elements and returns the longest keyframe `time` (in ms) attached to each LR2 bomb timer (50..69 —
 * 1P 50..59 / 2P 60..69, per the LR2 default 7-keys layout). The playfield uses the value to retire the lane's
 * `bombStartedAt` entry and its bomb timer once the skin's authored explosion animation has finished,
 * instead of pinning every chart to a hard-coded "LR2 default 150 ms" cycle.
 */
export function computeBombDurationsMs(skin: LR2Skin): Map<number, number> {
  return collectMaxKeyframeTimePerTimer(skin, LR2_TIMER.BOMB_1P, LR2_TIMER.BOMB_2P + LR2_LANE_TIMER_BANK_SIZE - 1);
}

/**
 * LR2 LN-hold-effect timers (`70..89` — 1P 70..79 / 2P 80..89). These fire while a long note is being held and stop on
 * release; `releaseLNHoldTimer` consults the returned span to fade out any sustain-glow / hold-sparkle elements gated
 * on the timer.
 */
export function computeLNHoldDurationsMs(skin: LR2Skin): Map<number, number> {
  return collectMaxKeyframeTimePerTimer(
    skin,
    LR2_TIMER.LN_HOLD_1P,
    LR2_TIMER.LN_HOLD_2P + LR2_LANE_TIMER_BANK_SIZE - 1,
  );
}

/**
 * Internal helper for {@link computeKeyOnFadeDurationsMs} / {@link computeBombDurationsMs}: scan every keyframe-bearing
 * element type and report the longest `time` per timer id within the given inclusive range. Single-keyframe elements
 * report `destination.time` so static authored placements still produce a span (otherwise the caller would never see
 * them).
 */
function collectMaxKeyframeTimePerTimer(skin: LR2Skin, minTimer: number, maxTimer: number): Map<number, number> {
  const result = new Map<number, number>();
  const visit = (entry: { destination?: LR2DestinationRect; keyframes?: LR2DestinationRect[] }): void => {
    const dst = entry.destination;
    if (!dst) return;
    const t = dst.timer;
    if (t < minTimer || t > maxTimer) return;
    const frames = entry.keyframes && entry.keyframes.length > 0 ? entry.keyframes : [dst];
    let span = result.get(t) ?? 0;
    for (const frame of frames) {
      if (Number.isFinite(frame.time) && frame.time > span) {
        span = frame.time;
      }
    }
    if (span > 0) result.set(t, span);
  };
  for (const image of skin.images) visit(image);
  for (const number of skin.numbers) visit(number);
  for (const text of skin.texts) visit(text);
  for (const bargraph of skin.bargraphs) visit(bargraph);
  for (const slider of skin.sliders) visit(slider);
  for (const imageSet of skin.dialectElements?.imageSets ?? []) visit(imageSet);
  return result;
}
