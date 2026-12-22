import { MINT_GOLD, CORAL, DIM, PEARL, type HaloPalette } from './palette.ts';
import {
  audioDrive,
  clamp,
  comboTier,
  easeOutCubic,
  effectProfile,
  flashingGreatColor,
  impulse,
  isFlashingGreat,
  judgeDisplayWord,
  LOADING_WORD,
  momentProgress,
  punchScale,
  resolveCabinetLayout,
  resolveJudgeWordY,
  resolveLanePlayLabel,
  resolveMilestoneArea,
  stageProgress,
  STAGE_SIDE_COLUMN,
  type BeMusicGameplayLayout,
} from '@be-music/player-skin-sdk';
import type { Container } from 'pixi.js';
import type { PixiChromeContext, PixiSkinDefinition } from '../../pixi-kit/index.ts';
import { resolveJudgeDisplays, resolveVisibleCombo } from '../judgements.ts';
import { resolveGrooveRect, resolveMilestoneSpot, resolvePortraitHUDColumn } from '../layout.ts';
import { COMBO_MILESTONE_SETTING, gameplayMoments, resolveMomentLanes } from '../moments.ts';
import { HaloField } from './field.ts';
import { HIT_MS, renderBombs } from './game-bursts.ts';
import { cabinetHUD } from './game-cabinet.ts';
import { GameHUD, count, ruleset, speed, tally, type Runtime, type Rect } from './game-hud.ts';
import { renderLanes, renderLongNote, renderMine, renderNote } from './game-lanes.ts';

export const haloGameplay: PixiSkinDefinition['gameplay'] = {
  renderChrome,
  renderLanes,
  renderLongNote,
  renderNote,
  renderMine,
  renderBombs,
  bombDurationMs: HIT_MS,
  guideLabel: {
    fontFamily: 'Orbitron',
    fontWeight: '500',
    fontSize: 11,
    colors: { bpm: MINT_GOLD.secondary, stop: CORAL, scroll: MINT_GOLD.accent, speed: MINT_GOLD.primary },
  },
  laneCover: {
    color: MINT_GOLD.base,
    stripeColor: MINT_GOLD.accent,
    stripeAlpha: 0.08,
    edgeColor: MINT_GOLD.primary,
    edgeAlpha: 0.72,
  },
};

const fields = new WeakMap<Container, HaloField>();

/** The monitor is a transparent window onto the host's BGA. Without video the field fills the window itself. */
function backdrop(
  colors: HaloPalette,
  { layer, layerPool, runtime, layout }: PixiChromeContext,
  bottom: number,
  frame?: Rect,
): void {
  const {
    bga,
    stage: { width, height },
    playfield,
  } = layout;
  const g = layerPool.acquireGraphics();
  let field = fields.get(layer);
  if (runtime.hasBGA && bga) {
    if (field) field.view.visible = false;
    g.rect(0, 0, width, height).fill(colors.base).rect(bga.x, bga.y, bga.w, bga.h).cut();
    g.roundRect(bga.x - 1.5, bga.y - 1.5, bga.w + 3, bga.h + 3, 3).stroke({
      color: colors.primary,
      alpha: 0.52,
      width: 1,
    });
  } else {
    if (!field) {
      field = new HaloField();
      layer.addChildAt(field.view, 0);
      fields.set(layer, field);
    }
    const now = runtime.nowMs ?? 0;
    const drive = audioDrive(runtime.audio, runtime.effects);
    const pulse = (1 - (runtime.beatPhase ?? 0)) ** 2;
    const energy =
      drive.level * 0.55 +
      drive.bass * 0.35 +
      pulse * 0.2 +
      impulse(runtime.impulseAtMs, now, 260) * 0.45 +
      comboTier(runtime.combo ?? 0) * 0.06;
    const cx = bga ? bga.x + bga.w / 2 : width / 2;
    const cy = bga ? bga.y + bga.h / 2 : height * 0.42;
    const radius = bga ? Math.min(bga.w, bga.h) * 0.32 : height * 0.41;
    field.view.visible = true;
    field.update(width, height, now / 1000, energy, runtime.effects ?? 'full', cx, cy, radius, colors);
    if (bga) {
      g.circle(cx, cy, radius * 0.56).stroke({ width: 0.7, color: colors.primary, alpha: 0.28 });
      g.circle(cx, cy, radius * 0.48).stroke({ width: 0.7, color: colors.accent, alpha: 0.21 });
      g.circle(cx, cy, 2).fill(PEARL);
    }
  }
  const top = Math.max(0.5, playfield.top - 2);
  for (const { cx, half } of resolveMomentLanes(layout, 0)) {
    g.roundRect(frame?.x ?? cx - half - 4, top, frame?.w ?? half * 2 + 8, bottom - top, 4)
      .fill({ color: colors.base, alpha: 0.96 })
      .stroke({ color: colors.primary, alpha: 0.44, width: 0.9 });
  }
}

function renderChrome(context: PixiChromeContext): void {
  const { layout, runtime } = context;
  const { playfield, stage, bga } = layout;
  const portrait = layout.orientation === 'portrait';
  const cabinet = !portrait && layout.mode !== 'touch' ? resolveCabinetLayout(layout) : undefined;
  const single = cabinet && !playfield.sides['2P'] ? cabinet : undefined;
  const hud = new GameHUD(context);
  backdrop(
    hud.colors,
    context,
    portrait ? stage.height : cabinet ? cabinet.keys.y + cabinet.keys.h + 4 : playfield.judgementY + 16,
    single?.gauge,
  );
  if (single)
    hud.g
      .rect(single.gauge.x + 3, Math.max(0, playfield.top), single.gauge.w - 6, 1)
      .fill({ color: hud.colors.primary, alpha: 0.5 });
  if (cabinet) cabinetHUD(hud, cabinet, layout, runtime);
  else mobileHUD(hud, layout, runtime);
  if (bga && !runtime.hasBGA) {
    const cx = bga.x + bga.w / 2;
    const cy = bga.y + bga.h - 8;
    hud.g.roundRect(cx - 47, cy - 7, 94, 14, 7).fill({ color: hud.colors.base, alpha: 0.86 });
    hud.text('SOUND ONLY', cx, cy, { anchorX: 0.5, letterSpacing: 2.7, size: 8 });
  }
  const progress = clamp(runtime.progressRatio ?? 0, 0, 1);
  const x = single ? (layout.playSide === '2P' ? single.gauge.x + single.gauge.w : single.gauge.x) : playfield.left - 4;
  const y = playfield.top + (playfield.judgementY - playfield.top) * progress;
  hud.g.rect(x - 0.7, playfield.top, 1.4, y - playfield.top).fill(hud.colors.primary);
  hud.g.circle(x, y, 3.5).fill(hud.colors.base).stroke({ color: hud.colors.primary, width: 1 });
  hud.g.circle(x, y, 1.5).fill(PEARL);
  const { top, judgementY } = playfield;
  const wordY = resolveJudgeWordY(portrait ? Math.round(top + (judgementY - top) * 0.58) : 236, playfield);
  if (runtime.loading) {
    for (const { cx, half, wordY: cy } of resolveMomentLanes(layout, wordY)) {
      const w = Math.min(160, half * 1.6);
      hud.text(LOADING_WORD, cx, cy - 48, { anchorX: 0.5, fill: PEARL, size: 13, letterSpacing: 3, maxWidth: w });
      hud.g.roundRect(cx - w / 2, cy - 31, w, 3, 1.5).fill({ color: hud.colors.primary, alpha: 0.25 });
      if (runtime.loadingProgress)
        hud.g.roundRect(cx - w / 2, cy - 31, w * runtime.loadingProgress, 3, 1.5).fill(hud.colors.primary);
    }
    return;
  }
  // On a wide single bank, put live feedback directly beside the notes, in the pace column.
  judgments(hud, layout, runtime, wordY, single?.graph?.bars);
  moments(hud, context, wordY);
}

function moments(hud: GameHUD, { layout, runtime, settings, layer }: PixiChromeContext, wordY: number): void {
  const events = gameplayMoments(layer, runtime);
  const effects = effectProfile(runtime.effects);
  if (!effects.enabled) return;
  const now = runtime.nowMs ?? 0;
  const { chartMs } = runtime;
  const { g } = hud;
  const clear = momentProgress(events.clearAtMs, now, 1100);
  if (clear !== undefined) {
    const { x, y, w, h } = gaugeRect(layout, runtime);
    const head = easeOutCubic(clear * 2) * w;
    const alpha = Math.min(1, (1 - clear) * 3);
    g.rect(x, y, head, h).fill({ color: hud.colors.secondary, alpha: 0.4 * alpha * effects.amount });
    g.circle(x + head, y + h / 2, h * 0.45).fill({ color: PEARL, alpha });
    hud.text('CLEAR LINE', x + w / 2, y + h / 2, {
      size: h,
      anchorX: 0.5,
      letterSpacing: 2,
      fill: PEARL,
      stroke: hud.colors.outline,
    }).alpha = alpha;
  }
  const t = momentProgress(events.milestone?.atMs, now, 1300);
  if (settings[COMBO_MILESTONE_SETTING.id] === true && events.milestone && t !== undefined) {
    const { bga } = layout;
    const spot = resolveMilestoneSpot(layout);
    const area = resolveMilestoneArea(layout.playfield.right, 346, layout.stage.width);
    const cx = bga ? bga.x + bga.w / 2 : (spot?.x ?? area.x + area.w / 2);
    const cy = bga ? bga.y + bga.h / 2 : (spot?.y ?? area.y + area.h / 2);
    const radius = bga ? Math.min(bga.w, bga.h) * 0.24 : 33;
    const fade = Math.min(1, t * 10, (1 - t) * 4);
    const pulse = (1 - easeOutCubic(t * 3)) * effects.amount;
    g.circle(cx, cy, radius * 1.3).fill({ color: hud.colors.base, alpha: 0.86 * fade });
    g.circle(cx, cy, radius * (1.05 + 0.25 * pulse)).stroke({ color: hud.colors.secondary, width: 1.4, alpha: fade });
    const digits = hud.number(String(events.milestone.value), cx, cy, {
      size: Math.round(radius * 0.57),
      anchorX: 0.5,
      maxWidth: radius * 1.6,
      scale: 1 + pulse * 0.18,
    });
    for (const digit of digits) digit.alpha = fade;
    hud.text('COMBO', cx, cy + radius * 0.54, {
      anchorX: 0.5,
      fill: hud.colors.secondary,
      letterSpacing: 2,
      maxWidth: radius * 1.5,
    }).alpha = fade;
  }
  const full = momentProgress(events.fullComboAtMs, now, 2600);
  const counting =
    chartMs !== undefined &&
    chartMs >= -2600 &&
    chartMs < 900 &&
    !runtime.lastJudge &&
    !runtime.judgeSides?.some((side) => side.judge);
  if (full === undefined && !counting) return;
  for (const bank of resolveMomentLanes(layout, wordY)) {
    if (full !== undefined && layout.twoPlayer && bank.side === '2P') continue;
    const ready = counting && chartMs < 0;
    const progress = full ?? (ready ? stageProgress(chartMs!, -2600, 2300) : stageProgress(chartMs!, 0, 900));
    const alpha = ready ? easeOutCubic(progress * 2) : Math.min(1, (1 - progress) * (full !== undefined ? 5 : 1));
    const cy = full === undefined ? bank.wordY : bank.top + (bank.bottom - bank.top) * 0.38;
    const fill = full === undefined ? hud.colors.primary : hud.colors.secondary;
    const radius = Math.min(bank.half - 6, 72) * (0.68 + 0.32 * easeOutCubic(progress * 2));
    g.circle(bank.cx, cy, radius).stroke({ color: fill, width: 1, alpha: alpha * effects.amount * 0.7 });
    hud.text(full !== undefined ? 'FULL COMBO' : ready ? 'READY' : 'START', bank.cx, cy, {
      anchorX: 0.5,
      fill,
      size: 22,
      letterSpacing: 2.5,
      maxWidth: bank.half * 2 - 16,
      stroke: hud.colors.outline,
    }).alpha = alpha;
  }
}

function judgments(hud: GameHUD, layout: BeMusicGameplayLayout, runtime: Runtime, wordY: number, graph?: Rect): void {
  const now = runtime.nowMs ?? 0;
  const effects = effectProfile(runtime.effects);
  const panelX = graph && graph.x + graph.w / 2;
  const panelY = graph && graph.y + graph.h - 43;
  for (const bank of resolveMomentLanes(layout, wordY)) {
    const mode = resolveLanePlayLabel(runtime, bank.side);
    if (mode)
      hud.text(mode, panelX ?? bank.cx, (panelY ?? bank.wordY) - 26, {
        letterSpacing: 2,
        anchorX: 0.5,
        fill: PEARL,
        stroke: hud.colors.outline,
      });
  }
  for (const display of resolveJudgeDisplays(runtime, layout)) {
    const { judge, lift, targetDiff, details = [] } = display;
    const x = panelX ?? display.x;
    const y = panelY ?? wordY + lift;
    const maxWidth = graph ? graph.w - 18 : display.maxWidth;
    const fill =
      effects.screenWide && isFlashingGreat(judge)
        ? flashingGreatColor(now, hud.colors.prism)
        : (hud.colors.judges[judge] ?? PEARL);
    hud.text(judgeDisplayWord(judge), x, y, {
      size: 19,
      anchorX: 0.5,
      letterSpacing: 3,
      maxWidth,
      fill,
      stroke: hud.colors.outline,
      scale: punchScale(runtime.judgeAtMs, now, 140, effects.amount * 0.14),
    });
    const detailY = y - (display.labelled ? 39 : 23);
    const slot = Math.min(maxWidth / Math.max(1, details.length), 82);
    details.forEach(({ text, tone, lane }, i) => {
      const prefix = lane === 'keys' ? 'KEY ' : lane === 'scratch' ? 'SCR ' : '';
      hud.number(prefix + text, x + (i - (details.length - 1) / 2) * slot, detailY, {
        anchorX: 0.5,
        maxWidth: slot - 4,
        fill: hud.colors.details[tone],
        stroke: hud.colors.outline,
      });
    });
    if (targetDiff) {
      hud.number(targetDiff.text, x, detailY - (details.length > 0 ? 14 : 0), {
        anchorX: 0.5,
        fill: hud.colors.details[targetDiff.tone],
        stroke: hud.colors.outline,
      });
    }
    const combo = resolveVisibleCombo(judge, display.combo);
    if (combo)
      hud.number(String(combo), x, y + 27, {
        anchorX: 0.5,
        size: 21,
        maxWidth: maxWidth - 20,
        fill: combo >= 200 ? hud.colors.secondary : PEARL,
        stroke: hud.colors.outline,
        scale: punchScale(runtime.judgeAtMs, now, 160, (combo % 100 === 0 ? 0.23 : 0.09) * effects.amount),
      });
  }
}

/** The clear-line sweep and the gauge share the same bounds, including a split touch strip. */
function gaugeRect(layout: BeMusicGameplayLayout, runtime: Runtime): Rect {
  const groove = resolveGrooveRect(layout);
  if (layout.mode !== 'touch' || layout.orientation === 'portrait') return groove;
  const available = layout.stage.width - 356 - 52;
  return { ...groove, x: 28, w: runtime.secondPlayer ? (available - 12) / 2 : available };
}

function mobileHUD(hud: GameHUD, layout: BeMusicGameplayLayout, runtime: Runtime): void {
  const portrait = layout.orientation === 'portrait';
  const { width } = layout.stage;
  const groove = gaugeRect(layout, runtime);
  // Leave the top corners to the host's pause and menu buttons.
  hud.g.rect(0, 0, width, 40).fill({ color: hud.colors.base, alpha: 0.9 });
  hud.g.rect(0, 39, width, 1).fill({ color: hud.colors.primary, alpha: 0.24 });
  hud.text(runtime.autoplay ? 'AUTO' : 'PLAY', 54, 20, {
    fill: runtime.autoplay ? hud.colors.secondary : hud.colors.primary,
    letterSpacing: 2,
  });
  hud.text('BPM', 138, 20);
  hud.number(String(Math.round(runtime.bpm ?? 0)), 222, 20, { size: 13, maxWidth: 55 });
  hud.text(runtime.floatingHiSpeed ? 'FHS' : 'SPEED', 260, 20);
  hud.number(`x${speed(runtime)}`, 374, 20, { size: 13, maxWidth: 67 });
  const rows = tally(runtime, hud.colors);
  if (portrait) {
    const { plate, score, tally: panel } = resolvePortraitHUDColumn(layout.stage, layout.bga);
    hud.panel(plate);
    hud.track({ ...plate, x: plate.x + 8, w: plate.w - 16 }, true);
    mobileScore(hud, score, runtime, true);
    hud.gauge(runtime, groove, groove.y - 14, `${ruleset(runtime)}  ·  `);
    if (!runtime.hidesJudgeCounts) {
      hud.panel(panel);
      const cell = (panel.w - 8) / 4;
      [...rows, ['MAX', DIM, runtime.maxCombo] as const].forEach(([label, fill, value], index) => {
        const x = panel.x + 4 + ((index % 4) + 0.5) * cell;
        const y = panel.y + 11 + Math.floor(index / 4) * 28;
        hud.text(label, x, y, { fill, anchorX: 0.5, size: 8 });
        hud.number(count(value), x, y + 13, { anchorX: 0.5, maxWidth: cell - 6 });
      });
    }
    return;
  }
  hud.text(ruleset(runtime), width - 54, 20, { anchorX: 1 });
  const mid = width - 356;
  mobileScore(hud, { x: mid, y: 361, w: 340, h: 105 }, runtime, false);
  hud.panel({ x: 16, y: 361, w: mid - 28, h: 48 });
  const second = runtime.secondPlayer;
  hud.gauge(runtime, groove, 375, second ? '1P ' : '');
  if (second) hud.gauge(second, { ...groove, x: 40 + groove.w }, 375, '2P ');
  const plate = { x: 16, y: 418, w: mid - 28, h: 48 };
  hud.panel(plate);
  hud.track({ ...plate, x: 24, w: plate.w - (second ? 180 : 16) }, true);
  if (second) {
    hud.text('2P EX SCORE', mid - 140, 431, { anchorX: 0.5 });
    hud.number(`${second.exScore}/${second.exScoreMax}`, mid - 140, 449, { anchorX: 0.5, maxWidth: 80 });
    hud.text('2P COMBO', mid - 60, 431, { anchorX: 0.5 });
    hud.number(count(second.combo), mid - 60, 449, { anchorX: 0.5, maxWidth: 70 });
  }
  if (!runtime.hidesJudgeCounts) {
    const { x, w: span } = STAGE_SIDE_COLUMN;
    hud.panel({ x, y: 50, w: span, h: 186 });
    rows.forEach(([label, fill, value], i) => {
      hud.text(label, x + 8, 68 + i * 25, { fill });
      hud.number(count(value), x + span - 8, 68 + i * 25, { size: 9, maxWidth: span - 49 });
    });
  }
}

function mobileScore(hud: GameHUD, rect: Rect, runtime: Runtime, compact: boolean): void {
  hud.panel(rect);
  const { x, y, w, h } = rect;
  const divider = x + w * 0.56;
  const right = x + w - 10;
  const size = compact ? 14 : 17;
  const ex = `${count(runtime.exScore)}/${count(runtime.exScoreMax)}`;
  const rate = (runtime.exScore ?? 0) / Math.max(1, runtime.exScoreMax ?? 0);
  hud.g.rect(divider, y + 10, 1, h - 20).fill({ color: hud.colors.primary, alpha: 0.28 });
  hud.text('SCORE', x + 10, y + 11);
  hud.number(count(runtime.score), divider - 10, y + 28, { size, maxWidth: divider - x - 20 });
  hud.text('EX', x + 10, y + 46);
  hud.number(ex, divider - 10, y + 46, { size: 9, maxWidth: divider - x - 40 });
  hud.text('COMBO', divider + 10, y + 11);
  hud.number(count(runtime.combo), right, y + 28, { size, maxWidth: right - divider - 10 });
  hud.text('RANK', divider + 10, y + 46);
  hud.text(runtime.rank && runtime.rank !== '-' ? runtime.rank : 'F', right, y + 46, {
    size: 12,
    anchorX: 1,
    fill: hud.colors.secondary,
  });
  if (!compact) {
    hud.text('EX RATE', x + 10, y + 69);
    hud.number(`${(rate * 100).toFixed(1)}%`, divider - 10, y + 69);
    hud.text('MAX', divider + 10, y + 69);
    hud.number(count(runtime.maxCombo), right, y + 69);
  }
  const span = divider - x - 20;
  const line = y + h - 9;
  hud.g.rect(x + 10, line, span, 2).fill({ color: DIM, alpha: 0.3 });
  hud.g.rect(x + 10, line, span * clamp(rate, 0, 1), 2).fill(rate >= 8 / 9 ? hud.colors.secondary : hud.colors.primary);
  for (let i = 1; i < 9; i++) hud.g.rect(x + 10 + (span * i) / 9, line - 1.5, 1, 5).fill({ color: PEARL, alpha: 0.6 });
}
