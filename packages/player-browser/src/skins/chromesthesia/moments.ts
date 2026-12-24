import {
  easeOutCubic,
  effectProfile,
  hash01,
  momentProgress,
  resolveMilestoneArea,
  stageProgress,
  trackMoments,
  type BeMusicGameplayLayout,
  type BeMusicRect,
  type BeMusicSkinSettingValues,
  type BeMusicSkinToggleSetting,
} from '@be-music/player-skin-sdk';
import type { Graphics } from 'pixi.js';
import { pointLayerFor } from '../pixi-kit/index.ts';
import { figure, label, type HUDDraw, type Runtime } from './hud.ts';
import { resolveGaugeRect, resolveMilestoneSpot } from './layout.ts';
import type { PlaySpace } from './play-space.ts';
import { moteColor } from './motes.ts';
import { popScale } from './spring.ts';
import { AQUA, STAR, GOLD, ROSE, VOID } from './style.ts';
import { lightTexture, poolTexture, quad, ringTexture, starTexture } from './textures.ts';

export const COMBO_MILESTONE_SETTING = {
  kind: 'toggle',
  id: 'comboMilestones',
  label: '100-combo milestones',
  default: false,
} satisfies BeMusicSkinToggleSetting;

const MILESTONE_MS = 1400;
const CLEAR_MS = 1200;
const FULL_COMBO_MS = 2800;
const MILESTONE_COLORS = [GOLD, AQUA, ROSE] as const;
/** Lights that rise from the line on a full combo, per bank. */
const RISING_LIGHTS = 300;

/** The lanes one bank's moments play in. */
export interface MomentLanes {
  side: '1P' | '2P';
  /** Their middle, and how far they reach to either side of it. */
  cx: number;
  half: number;
  top: number;
  /** The side's judgement line, after its LIFT. */
  bottom: number;
  /** Where the side's judgement word sits. */
  wordY: number;
}

/** The banks the count-in and the full combo play in: every side there is, or the playfield when no side is named. */
export function resolveMomentLanes(layout: BeMusicGameplayLayout, wordY: number): MomentLanes[] {
  const { left, right, top, judgementY, sides } = layout.playfield;
  const bank = (side: '1P' | '2P', from: number, to: number, line: number): MomentLanes => ({
    side,
    cx: (from + to) / 2,
    half: Math.max(40, (to - from) / 2),
    top,
    bottom: line,
    wordY: wordY + line - judgementY,
  });
  const banks = (['1P', '2P'] as const).flatMap((side) => {
    const bounds = sides[side];
    return bounds ? [bank(side, bounds.left, bounds.right, bounds.judgementY ?? judgementY)] : [];
  });
  return banks.length > 0 ? banks : [bank('1P', left, right, judgementY)];
}

/**
 * The play's showpieces: the count-in, a hundred more of combo (when the player wants it), the gauge reaching its line,
 * and a full combo. All of them stay in the lanes, on the monitor or on the gauge, where nothing has to be read.
 */
export function drawMoments(
  draw: HUDDraw,
  key: object,
  space: PlaySpace,
  runtime: Runtime,
  layout: BeMusicGameplayLayout,
  wordY: number,
  settings: BeMusicSkinSettingValues | undefined,
): void {
  const { nowMs } = draw;
  const { perfect = 0, great = 0, good = 0, bad = 0, poor = 0 } = runtime;
  const moments = trackMoments(key, {
    nowMs,
    combo: runtime.combo ?? 0,
    gauge: runtime.gauge ?? 0,
    clearThreshold: runtime.clearThreshold ?? 80,
    survival: runtime.gaugeSurvival === true,
    judged: perfect + great + good + bad + poor,
    totalNotes: runtime.totalNotes ?? 0,
    bad,
    poor,
  });
  const { enabled, amount, screenWide } = effectProfile(runtime.effects);
  if (!enabled) return;
  const light = draw.pool.acquireGraphics();
  light.label = 'chromesthesia/moments';
  light.blendMode = 'add';
  const banks = resolveMomentLanes(layout, wordY);
  if (runtime.chartMs !== undefined) {
    for (const bank of banks) drawCountIn(draw, light, runtime.chartMs, bank);
  }
  const milestone = momentProgress(moments.milestone?.atMs, nowMs, MILESTONE_MS);
  if (milestone !== undefined && moments.milestone && settings?.[COMBO_MILESTONE_SETTING.id] === true) {
    drawMilestone(draw, light, moments.milestone.value, milestone, layout);
  }
  const clear = momentProgress(moments.clearAtMs, nowMs, CLEAR_MS);
  if (clear !== undefined) drawClear(draw, light, clear, resolveGaugeRect(layout));
  const fullCombo = momentProgress(moments.fullComboAtMs, nowMs, FULL_COMBO_MS);
  if (fullCombo === undefined) return;
  for (const bank of banks) {
    // It is the 1P player's.
    if (layout.twoPlayer && bank.side === '2P') continue;
    if (moments.fullComboAtMs === nowMs) {
      space.field.fluid.splash({ x: bank.cx, y: bank.bottom, radius: 130, push: 900 * amount, glow: 2, hue: 0.12 });
    }
    drawFullCombo(draw, light, fullCombo, bank, amount, screenWide);
  }
}

/** READY comes into focus over a widening thread of light; START lands on the first beat and spreads into a ring. */
function drawCountIn(draw: HUDDraw, light: Graphics, chartMs: number, { cx, wordY, half }: MomentLanes): void {
  if (chartMs < -2600 || chartMs > 900) return;
  const { accent } = draw;
  const form = easeOutCubic(stageProgress(chartMs, -2600, 1400));
  const fade = 1 - stageProgress(chartMs, -300, 300);
  // Letters spread with the lanes' width.
  const reach = Math.min(1, half / 290);
  if (fade > 0) {
    const thread = 24 + (half - 34) * form;
    quad(light, lightTexture(), accent, 0.7 * fade, cx - thread, wordY + 14, thread * 2, 18);
    quad(light, lightTexture(), STAR, fade, cx - thread, wordY + 21.5, thread * 2, 3);
    const word = label(draw, 'READY', cx, wordY, {
      size: 26,
      fill: STAR,
      letterSpacing: (14 + 46 * (1 - form)) * reach,
      anchorX: 0.5,
      dropShadow: { color: accent, alpha: 0.9, blur: 12, distance: 0 },
    });
    word.alpha = form * fade;
  }
  const start = stageProgress(chartMs, 0, 900);
  if (start <= 0 || start >= 1) return;
  const spread = easeOutCubic(start);
  const width = half * 2.1 * spread;
  quad(light, ringTexture(), accent, (1 - start) ** 1.8 * 0.55, cx - width / 2, wordY - width / 2, width, width);
  const word = label(draw, 'START', cx, wordY, {
    size: 22,
    fill: STAR,
    letterSpacing: (16 + 22 * spread) * reach,
    anchorX: 0.5,
    scale: popScale(chartMs, 0.2),
    dropShadow: { color: accent, alpha: 0.9, blur: 12, distance: 0 },
  });
  word.alpha = (1 - start) ** 0.8;
}

/** The count rises on the monitor, or beside the lanes, inside rings that keep running out from it. */
function drawMilestone(draw: HUDDraw, light: Graphics, value: number, t: number, layout: BeMusicGameplayLayout): void {
  const { bga } = layout;
  const monitor = bga && bga.w > 0 ? bga : undefined;
  const area = resolveMilestoneArea(layout.playfield.right, 346, layout.stage.width);
  const spot = monitor ? undefined : resolveMilestoneSpot(layout);
  const cx = monitor ? monitor.x + monitor.w / 2 : (spot?.x ?? area.x + area.w / 2);
  const cy = monitor ? monitor.y + monitor.h / 2 : (spot?.y ?? area.y + area.h / 2 - 10);
  const fit = monitor ? Math.min(1, monitor.w / 304, monitor.h / 176) : spot ? Math.min(1, spot.w / 120) : 1;
  const size = (monitor ? 52 : 30) * fit;
  const color = MILESTONE_COLORS[Math.max(0, Math.floor(value / 100) - 1) % MILESTONE_COLORS.length]!;
  const alpha = Math.min(1, t / 0.08) * (1 - Math.max(0, (t - 0.65) / 0.35));
  const glow = size * 4.4;
  quad(light, lightTexture(), color, 0.75 * alpha, cx - glow / 2, cy - glow / 2, glow, glow);
  for (let ring = 0; ring < 3; ring += 1) {
    const age = stageProgress(t, ring * 0.1, 0.62);
    if (age <= 0 || age >= 1) continue;
    const width = size * (1 + 3.4 * easeOutCubic(age));
    quad(light, ringTexture(), color, (1 - age) ** 1.4 * 0.8, cx - width / 2, cy - width / 2, width, width);
  }
  const shade = { color: VOID, alpha: 0.9, blur: 8, distance: 0 };
  const glyphs = figure(draw, String(value), cx, cy, Math.round(size), {
    letterSpacing: 1.5 * fit,
    maxWidth: (monitor ? 200 : 112) * fit,
    anchorX: 0.5,
    scale: popScale(t * MILESTONE_MS, 0.34),
    dropShadow: shade,
  });
  for (const glyph of glyphs) glyph.alpha = alpha;
  const caption = label(draw, 'COMBO', cx, cy + size * 0.78, {
    size: Math.max(7, 11 * fit),
    fill: color,
    letterSpacing: 7 * fit,
    anchorX: 0.5,
    dropShadow: shade,
  });
  caption.alpha = alpha;
}

/** A swell of light runs the length of the gauge. */
function drawClear(draw: HUDDraw, light: Graphics, t: number, bar: BeMusicRect): void {
  const head = bar.x + bar.w * easeOutCubic(Math.min(1, t / 0.5));
  const fade = 1 - Math.max(0, (t - 0.55) / 0.45);
  const middle = bar.y + bar.h / 2;
  light.rect(bar.x, bar.y, Math.max(1, head - bar.x), bar.h).fill({ color: GOLD, alpha: 0.14 * fade });
  const size = bar.h * 4;
  const x = Math.min(head, bar.x + bar.w - size / 4);
  quad(light, lightTexture(), GOLD, fade, x - size / 2, middle - size / 2, size, size);
  const alpha = Math.min(1, t / 0.15) * fade;
  const word = label(draw, 'CLEAR LINE', bar.x + bar.w / 2, middle, {
    size: Math.min(12, bar.h),
    fill: STAR,
    letterSpacing: 3,
    maxWidth: bar.w - 24,
    anchorX: 0.5,
  });
  word.alpha = alpha;
  // The lit cells are nearly as bright as the word: it stands on a slab of its own.
  const plate = word.width + 16;
  draw.graphics
    .rect(bar.x + (bar.w - plate) / 2, bar.y - 2, plate, bar.h + 4)
    .fill({ color: VOID, alpha: 0.94 * alpha });
}

const RISE = { from: 0, delay: 0, life: 0, reach: 0, size: 0, phase: 0, hue: 0 };

/** The `index`th light of the full combo: the same ones every time. */
function risingLight(index: number): typeof RISE {
  const roll = (salt: number): number => hash01(index * 3.77 + salt * 57.3);
  RISE.from = roll(1) * 1.9 - 0.95;
  RISE.delay = roll(2) * roll(3) * 0.42;
  RISE.life = 0.34 + 0.42 * roll(4);
  RISE.reach = 0.35 + 0.75 * roll(5);
  RISE.size = roll(6) ** 2.4;
  RISE.phase = roll(7) * Math.PI * 2;
  RISE.hue = roll(8) ** 1.6;
  return RISE;
}

/** The whole bank lets go of its light at once: it rises from the line through the lanes, and the words form in it. */
function drawFullCombo(
  draw: HUDDraw,
  light: Graphics,
  t: number,
  { cx, half, top, bottom }: MomentLanes,
  amount: number,
  screenWide: boolean,
): void {
  const width = half * 2;
  const height = bottom - top;
  const fade = 1 - Math.max(0, (t - 0.8) / 0.2);
  const bloom = Math.max(0, 1 - t * 3.2) ** 1.5 * (screenWide ? 0.8 : 0.4);
  quad(light, poolTexture(), GOLD, bloom, cx - half, top, width, height);
  const fine = pointLayerFor(light, lightTexture());
  const stars = pointLayerFor(light, starTexture());
  for (let index = 0; index < RISING_LIGHTS * amount; index += 1) {
    const { from, delay, life, reach, size, phase, hue } = risingLight(index);
    const age = (t - delay) / life;
    if (age <= 0 || age >= 1) continue;
    // Quick off the line, slower as it climbs, and bending with its neighbours in one long wave.
    const y = bottom - height * reach * (1 - (1 - age) ** 2);
    const x = cx + half * (from + 0.04 * Math.sin(phase + age * 6) + 0.07 * Math.sin(y / 60 + t * 9) * age);
    const color = moteColor(0.04 + 0.86 * hue, 0.75 * (1 - age) ** 3 + 0.15);
    const alpha = (1 - age) ** 1.1 * fade;
    if (size > 0.35) stars.point(x, y, 10 + 22 * size, color, alpha);
    else fine.point(x, y, 4 + 14 * size, color, alpha);
  }
  const form = easeOutCubic(Math.min(1, t / 0.24));
  const word = label(draw, 'FULL COMBO', cx, Math.round(top + height * 0.4), {
    size: Math.max(14, Math.min(38, Math.floor((width - 64) / 8.8))),
    fill: STAR,
    letterSpacing: 3,
    maxWidth: width - 20,
    anchorX: 0.5,
    scale: popScale(t * FULL_COMBO_MS, 0.3),
    dropShadow: { color: GOLD, alpha: 1, blur: 16, distance: 0 },
  });
  word.alpha = form * fade;
}
