import {
  audioDrive,
  comboTier,
  effectProfile,
  impulse,
  type BeMusicGameplayLayout,
  type BeMusicRect,
} from '@be-music/player-skin-sdk';
import type { Graphics } from 'pixi.js';
import { addHUDText, type PixiChromeContext } from '../pixi-kit/index.ts';
import { drawCabinet } from './cabinet.ts';
import { mixLight, spectrumHex } from './color.ts';
import { drawLoading } from './gauge.ts';
import type { HUDDraw } from './hud.ts';
import { drawJudgements } from './judgements.ts';
import { resolveWells, resolveWordY, type Well } from './layout.ts';
import type { FieldBody, GlassPanel } from './light-field.ts';
import { drawMoments } from './moments.ts';
import { drawPortraitHUD, drawTouchHUD } from './open-hud.ts';
import { advancePlaySpace, playSpaceFor, waveOf } from './play-space.ts';
import { STAR, MIST, VOID, labelStyle } from './style.ts';
import type { SurfaceWave } from './wave.ts';

/**
 * The play screen around the lanes. Behind everything lies open space, rushing toward the player and stirred by every
 * hit; the wells the lanes stand in are cut into it, water moving at their feet, and the figures stand on solid slabs of
 * dark glass laid over it. Without a BGA the monitor is a window onto the body of light, which contracts with the music.
 */
export function renderChromesthesiaChrome({
  layer,
  overlayLayer,
  layerPool,
  overlayLayerPool,
  runtime,
  layout,
  settings,
}: PixiChromeContext): void {
  const nowMs = runtime.nowMs ?? 0;
  const { enabled, amount, screenWide } = effectProfile(runtime.effects);
  const drive = audioDrive(runtime.audio, runtime.effects);
  const tier = enabled ? Math.min(comboTier(runtime.combo ?? 0), screenWide ? 4 : 2) : 0;
  const press = impulse(runtime.impulseAtMs, nowMs, 320) * amount;
  const space = playSpaceFor(layer);
  advancePlaySpace(space, nowMs, 1 + 0.42 * tier + 0.9 * drive.level + 0.8 * press);

  const portrait = layout.orientation === 'portrait';
  const cabinet = !portrait && layout.mode === 'standard';
  const monitor = layout.bga && layout.bga.w > 0 ? layout.bga : undefined;
  const live = runtime.hasBGA === true && monitor !== undefined;
  // Deep blue at rest; the run brings in violet, then rose.
  const hue = 0.7 - 0.07 * tier + 0.05 * Math.sin(nowMs / 9000);
  const accent = spectrumHex(hue, 0.42);
  const pulse = (1 - (runtime.beatPhase ?? 0)) ** 2;

  const { view } = space.field;
  // Moving a child makes Pixi collect the whole layer again: only when it is out of place.
  if (layer.children[0] !== view) layer.addChildAt(view, 0);

  const back = layerPool.acquireGraphics();
  back.label = 'chromesthesia/wells';
  space.wells = resolveWells(layout);
  for (const well of space.wells) drawWell(back, well, accent);
  if (monitor) {
    drawMonitorFrame(back, monitor, accent, cabinet ? 0 : 6);
    if (!live) {
      addHUDText(
        layer,
        'SOUND ONLY',
        monitor.x + monitor.w / 2,
        monitor.y + monitor.h - 17.5,
        { ...labelStyle(MIST), size: 9, letterSpacing: 6, anchorX: 0.5 },
        layerPool,
      );
    }
  }

  const front = overlayLayerPool.acquireGraphics();
  front.label = 'chromesthesia/hud';
  const panels: GlassPanel[] = [];
  const draw: HUDDraw = { graphics: front, layer: overlayLayer, pool: overlayLayerPool, panels, accent, pulse, nowMs };
  drawProgress(draw, layout, runtime.progressRatio);
  if (portrait) drawPortraitHUD(draw, runtime, layout);
  else if (cabinet) drawCabinet(draw, runtime, layout);
  else drawTouchHUD(draw, runtime, layout);
  // In front of the keys: they stand in it.
  space.wells.forEach((well, index) => {
    const wave = waveOf(space, index);
    wave.step(enabled ? space.dt : 0);
    drawSurface(front, well, wave, accent, enabled ? nowMs / 1000 : undefined);
  });

  const wordY = resolveWordY(layout);
  if (runtime.loading) {
    const { left, right } = layout.playfield;
    drawLoading(
      draw,
      (left + right) / 2,
      wordY - 50,
      Math.min(180, (right - left) * 0.8),
      runtime.loadingProgress ?? 0,
    );
  } else {
    drawJudgements(draw, runtime, layout, wordY);
  }
  drawMoments(draw, layer, space, runtime, layout, wordY, settings);

  space.field.update({
    width: layout.stage.width,
    height: layout.stage.height,
    seconds: nowMs / 1000,
    dt: space.dt,
    drive,
    amount: enabled ? 0.45 + 0.55 * amount : 0.45,
    still: !enabled,
    speed: space.speed.value,
    vanish: monitor
      ? { x: monitor.x + monitor.w / 2, y: monitor.y + monitor.h / 2 }
      : { x: layout.stage.width / 2, y: layout.stage.height * 0.45 },
    lean: 0.05 * Math.sin(nowMs / 5200) * amount,
    hue,
    hueSpread: 0.28 + 0.05 * tier,
    dust: 0.8 + 0.12 * tier,
    streams: 0.75 + 0.18 * tier + 0.7 * press,
    ahead: 0.75 + 0.15 * tier,
    panels,
    ...(live ? { hole: monitor } : {}),
    ...(monitor && !live ? { body: monitorBody(monitor, nowMs, amount) } : {}),
  });
}

/** The body of light in an idle monitor: afloat, turning slowly, its tentacles trailing behind the panels around it. */
function monitorBody({ x, y, w, h }: BeMusicRect, nowMs: number, amount: number): FieldBody {
  const seconds = nowMs / 1000;
  const scale = Math.min(w, h) * 0.25;
  return {
    x: x + w / 2 + scale * 0.16 * Math.sin(seconds * 0.31) * amount,
    y: y + h * 0.4 + scale * 0.12 * Math.sin(seconds * 0.47) * amount,
    scale,
    light: 0.9,
    yaw: seconds * 0.22 * amount,
    pitch: 0.34 + 0.1 * Math.sin(seconds * 0.23) * amount,
    roll: 0.16 * Math.sin(seconds * 0.19) * amount,
  };
}

/** The shaft the notes fall in: darkness between two threads of light. */
function drawWell(graphics: Graphics, { x, y, w, h }: Well, accent: number): void {
  graphics.rect(x, y, w, h).fill({ color: VOID, alpha: 0.8 });
  for (const rail of [x - 1, x + w]) graphics.rect(rail, y, 1, h).fill({ color: accent, alpha: 0.7 });
  // It has a rim only where that is on the stage.
  if (y > 0) graphics.rect(x - 1, y, w + 2, 1).fill({ color: accent, alpha: 0.5 });
}

/** The surface and its two reflections: how far under it each lies (px), how much of its motion it shows, its line. */
const RIPPLES = [
  { depth: 5, motion: 0.2, stroke: 1, alpha: 0.28 },
  { depth: 2.5, motion: 0.5, stroke: 1, alpha: 0.5 },
  { depth: 0, motion: 1, stroke: 1.5, alpha: 1 },
] as const;

/**
 * The water at the foot of a well, seen from the side. It is never quite still, and every hit knocks it down under its
 * lane. Without `seconds` (effects off) it is a level line.
 */
function drawSurface(
  graphics: Graphics,
  { x, w, surface }: Well,
  wave: SurfaceWave,
  accent: number,
  seconds?: number,
): void {
  if (seconds === undefined) {
    graphics.rect(x - 1, surface, w + 2, 1).fill({ color: accent, alpha: 0.7 });
    return;
  }
  const steps = Math.max(16, Math.min(96, Math.round(w / 5)));
  for (const { depth, motion, stroke, alpha } of RIPPLES) {
    for (let step = 0; step <= steps; step += 1) {
      const at = step / steps;
      const idle = 0.8 * Math.sin(at * 11 + seconds * 1.7) + 0.5 * Math.sin(at * 23 - seconds * 2.6);
      const lift = wave.heightAt(at) + idle;
      // Like water, it dips less than it rises, which keeps it off the gauge below; and it is held at the rails.
      const height = lift * (lift < 0 ? 0.6 : 1) * motion * Math.min(1, 12 * Math.min(at, 1 - at));
      const y = surface + depth - height;
      if (step === 0) graphics.moveTo(x - 0.5, y);
      else graphics.lineTo(x - 0.5 + (w + 1) * at, y);
    }
    graphics.stroke({ color: depth === 0 ? mixLight(accent, STAR, 0.5) : accent, width: stroke, alpha, join: 'round' });
  }
}

function drawMonitorFrame(graphics: Graphics, { x, y, w, h }: BeMusicRect, accent: number, margin: number): void {
  graphics.rect(x - margin, y - margin, w + margin * 2, h + margin * 2).stroke({ color: accent, width: 1, alpha: 0.6 });
}

/** How far the track has come: a bead sinking down the left rail, from the top of the well to the judgement line. */
function drawProgress({ graphics, accent }: HUDDraw, layout: BeMusicGameplayLayout, progress = 0): void {
  if (!(progress > 0)) return;
  const { left, judgementY } = layout.playfield;
  const x = left - 4.5;
  const top = (layout.orientation === 'portrait' ? layout.playfield.top - 2 : 0) + 6;
  const y = top + (judgementY - top) * Math.min(1, progress);
  graphics.rect(x - 1, top, 2, y - top).fill({ color: STAR, alpha: 0.28 });
  graphics.circle(x, y, 4.5).fill(VOID).stroke({ color: accent, width: 1 });
  graphics.circle(x, y, 2.5).fill(STAR);
}
