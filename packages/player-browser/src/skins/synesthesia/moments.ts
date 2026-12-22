import { Graphics, type Container } from 'pixi.js';
import { resolveGrooveRect, resolveMilestoneSpot } from './layout.ts';
import { drawReticle } from './draw.ts';
import { emberColor, hsvToHex } from './space.ts';
import { SYN_AMBER, SYN_CYAN, SYN_DISPLAY_FONT, SYN_FLARE, SYN_MAGENTA, SYN_WHITE } from './style.ts';
import {
  easeOutCubic,
  type BeMusicRect,
  effectProfile,
  type MilestoneArea,
  momentProgress,
  trackMoments,
  resolveMilestoneArea,
  type BeMusicGameplayLayout,
  type BeMusicGameplayRuntime,
  type BeMusicSkinSettingValues,
  type BeMusicSkinToggleSetting,
  stageProgress,
} from '@be-music/player-skin-sdk';
import { addHUDNumber, type ChildPool } from '../pixi-kit/index.ts';
import { addSynesthesiaHUDText as addHUDText } from './figures.ts';

export const COMBO_MILESTONE_SETTING = {
  kind: 'toggle',
  id: 'comboMilestones',
  label: '100-combo milestones',
  default: false,
} satisfies BeMusicSkinToggleSetting;

const MILESTONE_MS = 1300;
const CLEAR_MS = 1100;
const FULL_COMBO_MS = 2600;
/** The full combo's sparks: where across the lanes each leaves the judge line, when, how long it lives, how far it climbs. */
const FULL_COMBO_RISE = riseParticles(77, 520);
const MILESTONE_COLORS = [SYN_AMBER, SYN_CYAN, SYN_MAGENTA] as const;

/** The 1P player's milestones, tracked independently for each gameplay scene. */
export function gameplayMoments(chromeLayer: Container, runtime: BeMusicGameplayRuntime) {
  return trackMoments(chromeLayer, {
    nowMs: runtime.nowMs ?? 0,
    combo: runtime.combo ?? 0,
    gauge: runtime.gauge ?? 0,
    clearThreshold: runtime.clearThreshold ?? 80,
    survival: runtime.gaugeSurvival === true,
    judged:
      (runtime.perfect ?? 0) + (runtime.great ?? 0) + (runtime.good ?? 0) + (runtime.bad ?? 0) + (runtime.poor ?? 0),
    totalNotes: runtime.totalNotes ?? 0,
    bad: runtime.bad ?? 0,
    poor: runtime.poor ?? 0,
  });
}

/**
 * Synesthesia showpieces, painted on the front layer:
 *
 * - the count-in, in the lanes where the judgement word will be: READY condenses out of wide-tracked light over a
 *   widening filament, then START flares out on the first beat;
 * - every 100 combo: the count glows in the middle of the BGA monitor, caught in a lock-on reticle that snaps shut on it;
 * - the clear line: a light sweep runs the length of the gauge;
 * - a full combo, in the lanes: the judge line flares, sparks stream up off it to the top of the lanes, and FULL COMBO
 *   glows gold over them.
 *
 * The count-in and the full combo stay inside the lanes, where the player is looking, and leave the rest of the screen
 * still. Double play shows them on both sides; a two-player battle shows the full combo on the 1P side only, since it is
 * the 1P player's.
 */
export function drawSynesthesiaMoments(
  chromeLayer: Container,
  layer: Container,
  runtime: BeMusicGameplayRuntime,
  hue: number,
  pool: ChildPool,
  layout: BeMusicGameplayLayout,
  /** Where the skin puts the judgement word, before a side's LIFT. */
  judgeWordY: number,
  settings?: BeMusicSkinSettingValues,
): void {
  const nowMs = runtime.nowMs ?? 0;
  const moments = gameplayMoments(chromeLayer, runtime);
  const effects = effectProfile(runtime.effects);
  if (!effects.enabled) return;
  const graphics = pool.acquireGraphics();
  graphics.label = 'synesthesia/moments';
  graphics.blendMode = 'add';

  // Misses get no effect at all: the playfield stays still and clear so the next notes read.

  const banks = resolveMomentLanes(layout, judgeWordY);
  if (runtime.chartMs !== undefined) {
    for (const bank of banks) {
      drawCountIn(graphics, layer, runtime.chartMs, { x: bank.cx, y: bank.wordY, half: bank.half - 10 }, hue, pool);
    }
  }
  const milestone = momentProgress(moments.milestone?.atMs, nowMs, MILESTONE_MS);
  if (settings?.[COMBO_MILESTONE_SETTING.id] === true && milestone !== undefined && moments.milestone) {
    drawMilestone(
      graphics,
      layer,
      moments.milestone.value,
      milestone,
      resolveMilestoneArea(layout.playfield.right, 346, layout.stage.width),
      layout.bga,
      resolveMilestoneSpot(layout),
      pool,
    );
  }
  const clear = momentProgress(moments.clearAtMs, nowMs, CLEAR_MS);
  if (clear !== undefined) {
    drawClear(graphics, layer, clear, resolveGrooveRect(layout), pool);
  }
  const fullCombo = momentProgress(moments.fullComboAtMs, nowMs, FULL_COMBO_MS);
  if (fullCombo !== undefined) {
    for (const bank of banks) {
      if (layout.twoPlayer && bank.side === '2P') continue;
      drawFullCombo(graphics, layer, fullCombo, nowMs, effects.screenWide, effects.amount, bank, pool);
    }
  }
}

/**
 * The count-in, centred on `at` (`half` is how far the filament under READY reaches either side once formed): READY
 * condensing out of wide-tracked light, then START flaring out on the first beat.
 */
function drawCountIn(
  graphics: Graphics,
  layer: Container,
  chartMs: number,
  at: { x: number; y: number; half: number },
  hue: number,
  pool: ChildPool,
): void {
  if (chartMs < -2600 || chartMs > 900) return;
  const color = hsvToHex(hue, 0.55, 1);
  const form = easeOutCubic(stageProgress(chartMs, -2600, 1400));
  const fade = 1 - stageProgress(chartMs, -300, 300);
  // The landscape filament grows to 290 either side; narrower stages scale the letter tracking with it.
  const reach = at.half / 290;
  if (fade > 0) {
    const cy = at.y;
    const half = 30 + (at.half - 30) * form;
    graphics.rect(at.x - half, cy + 22, half * 2, 1).fill({ color: SYN_WHITE, alpha: 0.85 * fade });
    graphics.rect(at.x - half, cy + 19, half * 2, 7).fill({ color, alpha: 0.18 * fade });
    const text = addHUDText(
      layer,
      'READY',
      at.x,
      cy,
      {
        size: 26,
        fill: SYN_WHITE,
        fontFamily: SYN_DISPLAY_FONT,
        letterSpacing: (10 + 40 * (1 - form)) * reach,
        anchorX: 0.5,
        anchorY: 0.5,
        dropShadow: { color, alpha: 1, blur: 14, distance: 0 },
      },
      pool,
    );
    text.alpha = form * fade;
  }
  // First beat: START flares out.
  const start = stageProgress(chartMs, 0, 900);
  if (start > 0 && start < 1) {
    const eased = easeOutCubic(start);
    const text = addHUDText(
      layer,
      'START',
      at.x,
      at.y,
      {
        size: 22,
        fill: SYN_WHITE,
        fontFamily: SYN_DISPLAY_FONT,
        letterSpacing: (12 + 20 * eased) * reach,
        anchorX: 0.5,
        anchorY: 0.5,
        dropShadow: { color, alpha: 1, blur: 14, distance: 0 },
      },
      pool,
    );
    text.alpha = 1 - start;
  }
}

function drawMilestone(
  graphics: Graphics,
  layer: Container,
  value: number,
  t: number,
  area: MilestoneArea,
  bga: BeMusicRect | undefined,
  spot: { x: number; y: number; w: number } | undefined,
  pool: ChildPool,
): void {
  // Each hundred takes the next accent light in turn: gold, electric blue, magenta.
  const color = MILESTONE_COLORS[Math.max(0, Math.floor(value / 100) - 1) % MILESTONE_COLORS.length]!;
  const compact = bga === undefined;
  const cx = bga ? bga.x + bga.w / 2 : (spot?.x ?? area.x + area.w / 2);
  const cy = bga ? bga.y + bga.h / 2 : (spot?.y ?? area.y + area.h / 2 - 10);
  const fit = bga ? Math.min(1, bga.w / 304, bga.h / 176) : spot ? Math.min(1, spot.w / 120) : 1;
  const alpha = Math.min(1, t / 0.12) * (1 - Math.max(0, (t - 0.7) / 0.3));
  const count = addHUDNumber(
    layer,
    String(value),
    cx,
    cy,
    {
      size: Math.round((compact ? 30 : 52) * fit),
      fill: SYN_WHITE,
      fontFamily: SYN_DISPLAY_FONT,
      letterSpacing: 4 * fit,
      maxWidth: (compact ? 112 : 184) * fit,
      stroke: { color: 0x000000, width: Math.max(2, 6 * fit), join: 'round' },
      anchorX: 0.5,
      anchorY: 0.5,
      dropShadow: { color, alpha: 1, blur: 18, distance: 0 },
      scale: 1.25 - 0.25 * easeOutCubic(Math.min(1, t / 0.25)),
    },
    pool,
  );
  for (const glyph of count) glyph.alpha = alpha;
  const snap = easeOutCubic(Math.min(1, t / 0.2));
  const lockW = (compact ? 120 : 190) * fit * (1.6 - 0.6 * snap);
  const lockH = (compact ? 74 : 110) * fit * (1.6 - 0.6 * snap);
  drawReticle(graphics, cx - lockW / 2, cy + (compact ? 14 * fit : 0) - lockH / 2, lockW, lockH, color, 0.9 * alpha, {
    arm: 14,
    width: 2,
  });
  const label = addHUDText(
    layer,
    'COMBO',
    cx,
    cy + (compact ? 28 : 38) * fit,
    {
      size: Math.max(6, Math.round(11 * fit)),
      stroke: { color: 0x000000, width: Math.max(2, 3 * fit), join: 'round' },
      fill: SYN_WHITE,
      fontFamily: SYN_DISPLAY_FONT,
      letterSpacing: 10 * fit,
      anchorX: 0.5,
      anchorY: 0.5,
      dropShadow: { color, alpha: 1, blur: 8, distance: 0 },
    },
    pool,
  );
  label.alpha = alpha;
}

function drawClear(graphics: Graphics, layer: Container, t: number, groove: BeMusicRect, pool: ChildPool): void {
  const color = SYN_AMBER;
  const head = groove.x + groove.w * easeOutCubic(Math.min(1, t / 0.5));
  const fade = 1 - Math.max(0, (t - 0.55) / 0.45);
  graphics.rect(groove.x, groove.y, head - groove.x, groove.h).fill({ color, alpha: 0.22 * fade });
  graphics
    .rect(Math.max(groove.x, Math.min(head - 2, groove.x + groove.w - 4)), groove.y, 4, groove.h)
    .fill({ color: SYN_WHITE, alpha: 0.9 * fade });
  graphics.circle(head, groove.y + groove.h / 2, Math.min(5, groove.h / 2)).fill({ color, alpha: 0.3 * fade });
  const text = addHUDText(
    layer,
    'CLEAR LINE',
    // The caption and sweep share the actual bar, regardless of the surrounding HUD arrangement.
    groove.x + groove.w / 2,
    groove.y + groove.h / 2,
    {
      size: Math.min(12, groove.h),
      fill: SYN_WHITE,
      fontFamily: SYN_DISPLAY_FONT,
      letterSpacing: 3,
      maxWidth: groove.w - 8,
      anchorX: 0.5,
      anchorY: 0.5,
      stroke: { color: 0x000000, width: 2 },
      dropShadow: { color: 0x000000, alpha: 1, blur: 4, distance: 0 },
    },
    pool,
  );
  text.alpha = Math.min(1, t / 0.15) * fade;
}

function drawFullCombo(
  graphics: Graphics,
  layer: Container,
  t: number,
  nowMs: number,
  screenWide: boolean,
  amount: number,
  lanes: MomentLanes,
  pool: ChildPool,
): void {
  const cx = lanes.cx;
  const cy = Math.round(lanes.top + (lanes.bottom - lanes.top) * 0.4);
  const laneWidth = lanes.half * 2;
  const fadeOut = 1 - Math.max(0, (t - 0.8) / 0.2);
  // A warm bloom over the lanes, with the full effects only (it flashes).
  const bloom = screenWide ? Math.max(0, 1 - t * 5) : 0;
  if (bloom > 0) {
    graphics
      .rect(cx - lanes.half, lanes.top, laneWidth, lanes.bottom - lanes.top)
      .fill({ color: SYN_FLARE, alpha: 0.55 * bloom });
  }
  // The judge line flares across the lanes, then sparks stream up off it to the lanes' top.
  const height = lanes.bottom - lanes.top;
  const flare = Math.max(0, 1 - t * 2.5);
  if (flare > 0) {
    for (let band = 0; band < 6; band += 1) {
      const reach = 6 + band * 10;
      graphics
        .rect(cx - lanes.half, lanes.bottom - reach, laneWidth, reach)
        .fill({ color: band === 0 ? SYN_WHITE : SYN_FLARE, alpha: 0.12 * flare * fadeOut });
    }
  }
  const sparkCount = Math.round(FULL_COMBO_RISE.length * amount);
  for (const spark of FULL_COMBO_RISE.slice(0, sparkCount)) {
    const life = (t - spark.delay) / spark.life;
    if (life <= 0 || life >= 1) continue;
    // Fast off the line, slowing as they climb, swaying a little.
    const climb = 1 - (1 - life) * (1 - life);
    const y = lanes.bottom - height * spark.reach * climb;
    const x = cx + lanes.half * (spark.u + 0.04 * Math.sin(spark.phase + life * 7));
    const color = spark.kind === 1 ? SYN_CYAN : spark.kind === 2 ? SYN_MAGENTA : emberColor(1 - life * 0.75);
    const size = spark.size * (1 - life * 0.6);
    const alpha = (1 - life) * fadeOut;
    // A streak behind each spark, longest while it is fastest.
    const streak = size * (2 + 10 * (1 - life));
    graphics.rect(x - size * 0.35, y, size * 0.7, streak).fill({ color, alpha: 0.35 * alpha });
    graphics.rect(x - size / 2, y - size / 2, size, size).fill({ color: life < 0.15 ? SYN_WHITE : color, alpha });
  }
  const form = easeOutCubic(Math.min(1, t / 0.3));
  const color = emberColor(0.6 + 0.3 * Math.sin(nowMs / 260));
  const text = addHUDText(
    layer,
    'FULL COMBO',
    cx,
    cy,
    {
      // Sized to the lanes (Orbitron's capitals run about 0.88 of the size, plus the tracking), and zoomed in instead
      // of tracked in, so it never spills over the lanes' sides.
      size: Math.max(14, Math.min(38, Math.floor((laneWidth - 24 - 10 * 4) / 8.8))),
      fill: SYN_WHITE,
      fontFamily: SYN_DISPLAY_FONT,
      letterSpacing: 4,
      scale: 0.85 + 0.15 * form,
      anchorX: 0.5,
      anchorY: 0.5,
      dropShadow: { color, alpha: 1, blur: 22, distance: 0 },
      maxWidth: laneWidth - 20,
    },
    pool,
  );
  text.alpha = form * fadeOut;
}

/** One bank of lanes the count-in and the full combo play in. */
export interface MomentLanes {
  side: '1P' | '2P';
  /** The lanes' centre and how far they reach either side of it. */
  cx: number;
  half: number;
  /** The lanes' top and the side's judge line (after its LIFT). */
  top: number;
  bottom: number;
  /** Where the side's judgement word sits, which the count-in takes. */
  wordY: number;
}

/**
 * The banks of lanes the count-in and the full combo play in: each play side present (both in double play and a
 * two-player battle), or the whole playfield when the layout names no side. A side's LIFT moves its judge line and its
 * judgement word, and the moments with them.
 */
export function resolveMomentLanes(layout: BeMusicGameplayLayout, judgeWordY: number): MomentLanes[] {
  const { left, right, top, judgementY, sides } = layout.playfield;
  const banks: MomentLanes[] = [];
  for (const side of ['1P', '2P'] as const) {
    const bounds = sides[side];
    if (!bounds) continue;
    const lift = (bounds.judgementY ?? judgementY) - judgementY;
    banks.push({
      side,
      cx: (bounds.left + bounds.right) / 2,
      half: Math.max(40, (bounds.right - bounds.left) / 2),
      top,
      bottom: judgementY + lift,
      wordY: judgeWordY + lift,
    });
  }
  if (banks.length > 0) return banks;
  return [
    {
      side: '1P',
      cx: (left + right) / 2,
      half: Math.max(40, (right - left) / 2),
      top,
      bottom: judgementY,
      wordY: judgeWordY,
    },
  ];
}

interface RiseParticle {
  /** Across the lanes, -1 (left edge) to 1. */
  u: number;
  delay: number;
  life: number;
  /** How far up the lanes it climbs, as a share of their height. */
  reach: number;
  size: number;
  phase: number;
  /** 0 ember, 1 cyan, 2 magenta. */
  kind: 0 | 1 | 2;
}

/** `count` rising sparks from a fixed seed, so every full combo looks the same. */
function riseParticles(seed: number, count: number): RiseParticle[] {
  let state = seed >>> 0;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  return Array.from({ length: count }, () => {
    const tint = next();
    return {
      u: next() * 1.9 - 0.95,
      delay: next() * next() * 0.45,
      life: 0.3 + next() * 0.4,
      reach: 0.35 + next() * 0.75,
      size: 1.2 + next() * next() * 3.2,
      phase: next() * Math.PI * 2,
      kind: tint < 0.12 ? 1 : tint < 0.2 ? 2 : 0,
    };
  });
}
