import { CORAL, DIM, PEARL } from './palette.ts';
import {
  clamp,
  firstScoreCaption,
  formatPacemakerLabel,
  formatScoreDiff,
  namesPlayersOnScore,
  resolveDifficultyName,
  resolveScorePace,
  resolveScratchAngle,
  resolveStageLabel,
  secondScoreCaption,
  type BeMusicGameplayLayout,
  type CabinetLayout,
} from '@be-music/player-skin-sdk';
import { clampPercent } from '../player-hud.ts';
import { LANE_INK } from './game-lanes.ts';
import { count, ruleset, speed, tally, type GameHUD, type Rect, type Runtime } from './game-hud.ts';

export function cabinetHUD(
  hud: GameHUD,
  cabinet: CabinetLayout,
  layout: BeMusicGameplayLayout,
  runtime: Runtime,
): void {
  const { keys, stage, controls, players, center, graph, gauge, gaugeLabelY, secondSide } = cabinet;
  const second = runtime.secondPlayer;
  const { g } = hud;
  for (const { channel, kind, x, w } of layout.lanes) {
    const light = hud.colors[LANE_INK[kind].light];
    const beam = runtime.keyBeams?.[channel ?? ''] ?? 0;
    const cx = x + w / 2;
    // The cabinet keyboard replaces the short key caps. Leave the directional wheel arrows visible.
    if (kind !== 'wheel-up' && kind !== 'wheel-down') g.rect(x, keys.y, w, keys.h).fill(hud.colors.base);
    if (kind === 'white' || kind === 'black') {
      const y = keys.y + (kind === 'black' ? 1 : 6);
      const inset = Math.min(w / 6, 2);
      g.roundRect(x + inset, y, w - inset * 2, keys.h - 7, 3)
        .fill({ color: light, alpha: 0.09 + 0.75 * beam })
        .stroke({ color: light, alpha: 0.5 + 0.5 * beam, width: 0.9 });
      g.rect(x + w * 0.32, y + keys.h - 12, w * 0.36, 1).fill({ color: light, alpha: 0.6 });
    } else {
      const cy = keys.y + keys.h / 2;
      const radius = Math.min(keys.h, w) / 2 - 1;
      const angle = resolveScratchAngle(runtime.chartBeat ?? 0, runtime.scratchInputs?.[channel ?? ''], runtime.nowMs);
      g.circle(cx, cy, radius)
        .fill(hud.colors.base)
        .stroke({ color: light, width: 1, alpha: 0.5 + 0.5 * beam });
      g.circle(cx, cy, radius * 0.48).fill({ color: light, alpha: 0.3 + 0.65 * beam });
      g.circle(cx + Math.cos(angle) * radius * 0.78, cy + Math.sin(angle) * radius * 0.78, 1.6).fill(light);
    }
  }
  if (center) {
    hud.panel(center);
    hud.number(count(clampPercent(runtime.gauge ?? 0)), center.x + center.w / 2, center.y + center.h / 2, {
      maxWidth: center.w - 6,
      anchorX: 0.5,
      size: 13,
      fill: hud.colors.primary,
    });
  }
  hud.gauge(runtime, gauge, gaugeLabelY, second ? '1P ' : '', !center);
  const speedLabel = runtime.floatingHiSpeed ? 'FHS' : 'HI-SPEED';
  figure(hud, cabinet.score, firstScoreCaption(cabinet, runtime), count(runtime.score));
  figure(hud, cabinet.hiSpeed, speedLabel, speed(runtime));
  if (second && secondSide) {
    hud.gauge(second, secondSide.gauge, gaugeLabelY, '2P ');
    figure(hud, secondSide.score, secondScoreCaption(cabinet, runtime), count(second.score));
    figure(hud, secondSide.hiSpeed, speedLabel, speed(runtime));
  }
  if (graph) {
    if (!layout.playfield.sides['2P']) {
      const { bars } = graph;
      const h = 108;
      hud.panel({ ...bars, y: bars.y + bars.h - h, h });
      paceGraph(hud, { ...graph, bars: { ...bars, h: bars.h - h - 8 } }, runtime);
    } else paceGraph(hud, graph, runtime);
  }

  hud.panel(stage);
  if (controls) hud.panel(controls);
  const compact = !controls && stage.w < 260;
  hud.text(
    resolveStageLabel(runtime.course, runtime.practice).toUpperCase(),
    stage.x + stage.w / 2,
    stage.y + stage.h / 2,
    {
      size: compact ? 8 : 10,
      fill: PEARL,
      letterSpacing: compact ? 0.8 : 2,
      anchorX: 0.5,
      maxWidth: stage.w - (controls ? 12 : compact ? 116 : 152),
    },
  );
  const ends = controls ?? stage;
  const cy = ends.y + ends.h / 2;
  const mode = runtime.autoplay ? hud.colors.secondary : hud.colors.primary;
  g.circle(ends.x + 12, cy, 4.5).stroke({ color: mode, width: 0.8 });
  g.circle(ends.x + 12, cy, 1.8).fill(mode);
  hud.text(runtime.autoplay ? 'AUTO' : 'PLAY', ends.x + 22, cy, { fill: mode, size: 8 });
  hud.text(ruleset(runtime), ends.x + ends.w - 9, cy, { size: 8, anchorX: 1, maxWidth: compact ? 46 : 64 });

  hud.panel(players);
  const { x, y, w, h } = players;
  // The 48-key field leaves just one narrow information column beside both banks.
  const stacked = cabinet.doublePlay || w < 280;
  const playerW = Math.min(116, w * 0.34);
  const secondW = second ? Math.min(playerW, 82) : 0;
  hud.track(
    stacked
      ? { x: x + 8, y: y + 2, w: w - 16, h: h - 26 }
      : { x: x + playerW + 8, y, w: w - playerW - secondW - 16, h },
  );
  const difficulty = resolveDifficultyName(runtime.chart);
  const level = runtime.chart?.playLevel ?? '-';
  const levelY = y + h - (stacked ? 11 : 14);
  if (difficulty) {
    g.roundRect(x + 8, levelY - 7, 61, 14, 5).fill({ color: hud.colors.secondary, alpha: 0.12 });
    hud.text(difficulty, x + 38.5, levelY, { anchorX: 0.5, fill: hud.colors.secondary, size: 7.5, maxWidth: 57 });
  }
  hud.number(`Lv.${level}`, x + (difficulty ? 74 : 8), levelY, { anchorX: 0, maxWidth: 35, size: 9 });
  if (!stacked) {
    hud.text(runtime.playerName ?? 'PLAYER 1P', x + 8, y + 14, { maxWidth: playerW - 12 });
    if (second) {
      hud.text(second.name ?? 'PLAYER 2P', x + w - 8, y + 14, { anchorX: 1, maxWidth: secondW - 12 });
      hud.number(`EX ${count(second.exScore)}`, x + w - 8, levelY, { size: 10, maxWidth: secondW - 12 });
    }
  } else if (!namesPlayersOnScore(cabinet)) {
    hud.text(runtime.playerName ?? 'PLAYER 1P', x + w - 8, levelY, {
      anchorX: 1,
      size: 8,
      maxWidth: Math.max(6, w - 120),
    });
  }
  judgePanel(hud, cabinet.judge, runtime);
  tempoPanel(hud, cabinet.bpm, cabinet.tempo, runtime);
}

function figure(hud: GameHUD, rect: Rect, caption: string, value: string): void {
  hud.panel(rect);
  const { x, y, w, h } = rect;
  const short = h < 44;
  hud.text(caption, x + 9, y + h * 0.26, { maxWidth: w - 18, size: short ? 8 : 9 });
  hud.number(value, x + w - 9, y + h * 0.68, { size: short ? 12 : 17, maxWidth: w - 18 });
}

function paceGraph(hud: GameHUD, graph: NonNullable<CabinetLayout['graph']>, runtime: Runtime): void {
  const { header, bars, footer } = graph;
  const pace = resolveScorePace(runtime);
  const { g } = hud;
  hud.panel(header);
  const rows = [
    [runtime.secondPlayer ? '1P' : 'YOU', pace.exScore, hud.colors.primary],
    ['PACEMAKER', pace.target.exScore, hud.colors.secondary],
  ] as const;
  rows.forEach(([label, value, fill], i) => {
    const y = header.y + 15 + i * 24;
    hud.text(label, header.x + 9, y, { fill, size: 8, maxWidth: header.w - 65 });
    hud.number(count(value), header.x + header.w - 9, y, { size: 12, maxWidth: 45 });
  });
  hud.panel(bars);
  const { x, y, w, h } = bars;
  const bottom = y + h - 42;
  const height = h - 69;
  const scoreY = (score: number) => bottom - height * clamp(score / Math.max(1, pace.max), 0, 1);
  hud.text('MAX SCORE', x + 9, y + 13, { size: 8 });
  hud.number(count(pace.max), x + w - 9, y + 13, { fill: DIM, size: 9, maxWidth: w - 78 });
  for (let i = 0; i <= 9; i++) {
    const at = bottom - (height * i) / 9;
    g.rect(x + 32, at, w - 40, 0.8).fill({ color: DIM, alpha: i >= 6 ? 0.32 : 0.15 });
    if (i >= 6 && i < 9) hud.text('A'.repeat(i - 5), x + 8, at, { size: 8, fill: hud.colors.secondary });
  }
  const tracks = [
    [pace.max, pace.exScore, hud.colors.primary],
    [pace.best?.exScore, pace.best?.pace, hud.colors.accent],
    [pace.target.exScore, pace.target.pace, hud.colors.secondary],
  ] as const;
  const pitch = (w - 40) / 3;
  tracks.forEach(([end, now, color], i) => {
    if (end === undefined || now === undefined) return;
    const bx = x + 35 + i * pitch;
    const bw = pitch - 6;
    const head = scoreY(now);
    g.roundRect(bx, scoreY(end), bw, bottom - scoreY(end), 3).fill({ color, alpha: 0.11 });
    if (now > 0) g.roundRect(bx, head, bw, bottom - head, 2).fill({ color, alpha: 0.78 });
    g.roundRect(bx, head - 1, bw, 2, 1).fill(color);
  });
  const diffs = [
    ['TARGET', pace.target.diff, hud.colors.secondary],
    ['MY BEST', pace.best?.diff, hud.colors.accent],
  ] as const;
  diffs.forEach(([label, diff, fill], i) => {
    const cy = bottom + 13 + i * 17;
    hud.text(label, x + 9, cy, { fill, size: 8 });
    hud.number(diff === undefined ? '----' : formatScoreDiff(diff), x + w - 9, cy, {
      size: 9,
      maxWidth: w - 64,
      fill: diff === undefined ? DIM : diff >= 0 ? hud.colors.primary : CORAL,
    });
  });
  hud.panel(footer);
  const row = footer.y + footer.h * 0.26;
  hud.text('OPTION', footer.x + 9, row, { size: 8 });
  hud.text((runtime.random1P ?? 'OFF').replace(/^[^:]*:/, ''), footer.x + footer.w - 9, row, {
    fill: PEARL,
    anchorX: 1,
    maxWidth: footer.w - 61,
  });
  const cy = footer.y + footer.h * 0.69;
  g.roundRect(footer.x + 8, cy - 11, footer.w - 16, 22, 6).fill({ color: hud.colors.secondary, alpha: 0.11 });
  hud.text(formatPacemakerLabel(pace.target.label), footer.x + footer.w / 2, cy, {
    fill: hud.colors.secondary,
    size: 8.5,
    anchorX: 0.5,
    maxWidth: footer.w - 23,
  });
}

function judgePanel(hud: GameHUD, rect: Rect, runtime: Runtime): void {
  hud.panel(rect);
  const { x, y, w, h } = rect;
  const { g } = hud;
  hud.text(runtime.secondPlayer ? '1P JUDGE' : 'JUDGE', x + 10, y + 12);
  if (runtime.hidesJudgeCounts) return;
  const rows = tally(runtime, hud.colors);
  const right = x + w * 0.42;
  const counts = [...rows.slice(0, 5), ['CB', DIM, (runtime.bad ?? 0) + (runtime.poor ?? 0)] as const];
  counts.forEach(([label, fill, value], index) => {
    const rowY = y + 20 + ((index + 0.5) * (h - 24)) / counts.length;
    hud.text(label, x + 10, rowY, { fill, size: 8 });
    hud.number(count(value), right, rowY, { size: 9, maxWidth: right - x - 28 });
  });
  rows.slice(5).forEach(([label, fill, value], index) => {
    const cx = (right + x + w - 30) / 2;
    const cy = y + 14 + ((index + 0.5) * (h - 14)) / 2;
    hud.text(label, cx, cy - 8, { fill, anchorX: 0.5, size: 8 });
    hud.number(count(value), cx, cy + 6, { anchorX: 0.5, size: 11, maxWidth: w * 0.58 - 38 });
  });
  const mx = x + w - 18;
  const middle = y + h / 2;
  hud.text('LATE', mx, y + 12, { size: 7, anchorX: 0.5 });
  hud.text('EARLY', mx, y + h - 12, { size: 7, anchorX: 0.5 });
  g.rect(mx - 0.5, y + 22, 1, h - 44).fill({ color: DIM, alpha: 0.55 });
  g.rect(mx - 6, middle, 12, 1).fill(PEARL);
  const delta = runtime.lastJudgeDeltaMs;
  if (delta !== undefined) {
    const windowMs = Math.max(1, runtime.judgeWindows?.note.great.lateMs ?? 40);
    const my = middle - clamp(delta / windowMs, -1, 1) * (h / 2 - 22);
    const color = delta > 0 ? hud.colors.secondary : delta < 0 ? hud.colors.accent : hud.colors.primary;
    g.circle(mx, my, 5).fill(hud.colors.base).stroke({ color, width: 1 });
    g.circle(mx, my, 2.5).fill(color);
  }
}

function tempoPanel(hud: GameHUD, bpm: Rect, tempo: Rect, runtime: Runtime): void {
  hud.panel(bpm);
  const { x, y, w, h } = bpm;
  const current = runtime.bpm ?? 0;
  for (const [i, label, value] of [
    [0, 'MIN', runtime.minBPM ?? current],
    [1, 'BPM', current],
    [2, 'MAX', runtime.maxBPM ?? current],
  ] as const) {
    const cx = x + ((i + 0.5) * w) / 3;
    hud.text(label, cx, y + h * 0.26, { anchorX: 0.5, size: 8, fill: i === 1 ? hud.colors.primary : DIM });
    hud.number(String(Math.round(value)), cx, y + h * 0.65, {
      anchorX: 0.5,
      size: i === 1 ? Math.min(18, h * 0.4) : 10,
      maxWidth: w / 3 - 5,
    });
  }
  hud.panel(tempo);
  const rate = runtime.tempo ?? 1;
  const stack = tempo.w < 100;
  const cx = tempo.x + tempo.w / 2;
  const cy = tempo.y + tempo.h / 2;
  hud.text('TEMPO', stack ? cx : tempo.x + 10, stack ? cy - 8 : cy, { size: 8, anchorX: stack ? 0.5 : 0 });
  hud.number(rate === 1 ? 'OFF' : `x${rate.toFixed(2)}`, stack ? cx : tempo.x + tempo.w - 10, stack ? cy + 6 : cy, {
    fill: rate === 1 ? PEARL : hud.colors.secondary,
    size: 10,
    anchorX: stack ? 0.5 : 1,
    maxWidth: tempo.w - (stack ? 10 : 58),
  });
}
