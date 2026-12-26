import {
  buttonKeyCircle,
  firstScoreCaption,
  formatPacemakerLabel,
  formatScoreDiff,
  isSplitPlayfield,
  namesPlayersOnScore,
  resolveCabinetLayout,
  resolveDifficultyName,
  resolveScorePace,
  resolveScratchAngle,
  resolveStageLabel,
  secondScoreCaption,
  type BeMusicGameplayLayout,
  type BeMusicRect,
  type CabinetLayout,
  type ScorePace,
} from '@be-music/player-skin-sdk';
import { drawGauge, gaugeName, secondGauge, type GaugeState } from './gauge.ts';
import {
  UNTITLED,
  clampPercent,
  drawModeLight,
  drawSongInfo,
  figure,
  formatCount,
  formatHiSpeed,
  glass,
  hairline,
  label,
  songLine,
  type HUDDraw,
  type Runtime,
} from './hud.ts';
import { drawPedalKey, drawRoundKey } from './keys.ts';
import {
  AQUA,
  DIM,
  FAST_COLOR,
  STAR,
  GOLD,
  INK,
  laneGlow,
  MIST,
  RED,
  ROSE,
  SLOW_COLOR,
  VIOLET,
  VOID,
} from './style.ts';

/** DJ level lines on the graph, as shares of the most EX score there is. */
const RANK_LINES = [
  ['AAA', 8 / 9],
  ['AA', 7 / 9],
  ['A', 6 / 9],
] as const;

/**
 * The landscape play HUD in the cabinet layout: keys, gauge, score and hi-speed under the lanes, the score graph beside
 * them, and the stage band, the players, the judgement counts, the BPM and the tempo around the monitor.
 */
export function drawCabinet(draw: HUDDraw, runtime: Runtime, layout: BeMusicGameplayLayout): void {
  const cabinet = resolveCabinetLayout(layout);
  drawKeys(draw, cabinet.keys, layout, runtime);
  drawGauges(draw, cabinet, runtime);
  if (cabinet.center) drawCenter(draw, cabinet.center, runtime);
  const speedCaption = runtime.floatingHiSpeed ? 'FHS' : 'HI-SPEED';
  drawFigure(draw, cabinet.score, firstScoreCaption(cabinet, runtime), formatCount(runtime.score));
  drawFigure(draw, cabinet.hiSpeed, speedCaption, formatHiSpeed(runtime));
  if (cabinet.graph) drawGraph(draw, cabinet.graph, resolveScorePace(runtime), runtime);
  drawStage(draw, cabinet.stage, runtime, cabinet.controls);
  if (cabinet.doublePlay) drawChartStack(draw, cabinet.players, runtime, !namesPlayersOnScore(cabinet));
  else drawPlayers(draw, cabinet.players, runtime);
  if (cabinet.secondSide && runtime.secondPlayer) {
    const { score, hiSpeed } = cabinet.secondSide;
    drawFigure(draw, score, secondScoreCaption(cabinet, runtime), formatCount(runtime.secondPlayer.score));
    drawFigure(draw, hiSpeed, speedCaption, formatHiSpeed(runtime));
  }
  drawJudge(draw, cabinet.judge, runtime);
  drawBPM(draw, cabinet.bpm, runtime);
  drawTempo(draw, cabinet.tempo, runtime.tempo ?? 1);
}

/**
 * The keys and the turntable under the lanes. A pressed key fills with its lane's light and sinks a little, and rises
 * again as the light runs out; the turntable is a dark disc with its needle of light turning on it. A 9 KEY lane has a
 * round button in its colour, and a foot pedal a plate lower down.
 */
function drawKeys(draw: HUDDraw, strip: BeMusicRect, layout: BeMusicGameplayLayout, runtime: Runtime): void {
  const { graphics, pulse } = draw;
  const { playfield } = layout;
  const banks = isSplitPlayfield(playfield) ? Object.values(playfield.sides) : [playfield];
  for (const bank of banks) {
    if (bank)
      graphics.rect(bank.left - 4, strip.y, bank.right - bank.left + 8, strip.h).fill({ color: VOID, alpha: 0.96 });
  }
  for (const lane of layout.lanes) {
    const lit = runtime.keyBeams?.[lane.channel ?? ''] ?? 0;
    const glow = laneGlow(lane);
    if (lane.button) {
      drawRoundKey(graphics, buttonKeyCircle(lane.x, lane.w, strip.y, strip.h), glow, lit);
      continue;
    }
    if (lane.kind === 'pedal') {
      drawPedalKey(graphics, { x: lane.x, y: strip.y, w: lane.w, h: strip.h }, glow, lit);
      continue;
    }
    if (lane.kind === 'white' || lane.kind === 'black') {
      const inset = Math.min(2, lane.w / 6);
      const x = lane.x + inset;
      const w = lane.w - 2 * inset;
      const sunk = lit * lit;
      const y = strip.y + (lane.kind === 'black' ? 0 : 6) + sunk;
      const h = strip.h - 6 - sunk;
      graphics.rect(x, y, w, h).fill({ color: lane.kind === 'white' ? INK : VOID, alpha: 0.75 });
      if (lit > 0) {
        graphics.rect(x, y, w, h).fill({ color: glow, alpha: lit * 0.55 });
        graphics.rect(x + 1, y + h * 0.5, w - 2, h * 0.5 - 1).fill({ color: STAR, alpha: sunk * 0.4 });
      }
      graphics.rect(x, y, w, h).stroke({ color: glow, width: 1, alpha: 0.32 + lit * 0.6, alignment: 1 });
      continue;
    }
    const radius = Math.max(2, Math.min(lane.w / 2, strip.h / 2) - 1);
    const cx = lane.x + lane.w / 2;
    const cy = strip.y + strip.h / 2;
    const input = runtime.scratchInputs?.[lane.channel ?? ''];
    const angle = resolveScratchAngle(runtime.chartBeat ?? 0, input, runtime.nowMs);
    graphics.circle(cx, cy, radius).fill({ color: INK, alpha: 0.7 });
    if (lit > 0) graphics.circle(cx, cy, radius).fill({ color: glow, alpha: 0.45 * lit });
    graphics.circle(cx, cy, radius).stroke({ color: glow, width: 1, alpha: 0.4 + 0.55 * lit, alignment: 1 });
    graphics.circle(cx, cy, radius * 0.64).stroke({ color: glow, width: 0.75, alpha: 0.2 + 0.3 * lit });
    const tipX = cx + Math.cos(angle) * (radius - 2);
    const tipY = cy + Math.sin(angle) * (radius - 2);
    graphics
      .moveTo(cx + Math.cos(angle) * radius * 0.3, cy + Math.sin(angle) * radius * 0.3)
      .lineTo(tipX, tipY)
      .stroke({ color: glow, width: 1.5, alpha: 0.9, cap: 'round' });
    graphics.circle(tipX, tipY, 1.4).fill({ color: STAR, alpha: 0.95 });
    graphics.circle(cx, cy, radius * 0.24).fill({ color: glow, alpha: 0.35 + 0.2 * pulse + 0.4 * lit });
  }
}

/** The gauge under the keys, split in two in a two-player play. */
function drawGauges(draw: HUDDraw, cabinet: CabinetLayout, runtime: Runtime): void {
  const { gauge, gaugeLabelY } = cabinet;
  const second = runtime.secondPlayer;
  // In double play the box between the keys shows the value, so the gauge's own line only names it.
  const showValue = second !== undefined || cabinet.center === undefined;
  const one = (state: GaugeState, bar: BeMusicRect, prefix: string): void => {
    // It has no frame of its own, only enough glass that no star stands beside its figure like a decimal point.
    const top = gaugeLabelY - 8;
    glass(draw, { x: bar.x - 7, y: top, w: bar.w + 14, h: bar.y + bar.h + 4 - top }, { rim: 0 });
    label(draw, gaugeName(state, prefix), bar.x, gaugeLabelY, { maxWidth: showValue ? bar.w - 48 : bar.w });
    if (showValue) {
      const value = `${Math.floor(clampPercent(state.gauge))}%`;
      figure(draw, value, bar.x + bar.w, gaugeLabelY, 11, { anchorX: 1 });
    }
    drawGauge(draw.graphics, state, bar);
  };
  if (!second) {
    one(runtime, gauge, '');
    return;
  }
  if (cabinet.secondSide) {
    one(runtime, gauge, '1P ');
    one(secondGauge(runtime), cabinet.secondSide.gauge, '2P ');
    return;
  }
  const split = gauge.x + (gauge.w + 12) / 2;
  one(runtime, { ...gauge, w: split - 12 - gauge.x }, '1P ');
  one(secondGauge(runtime), { ...gauge, x: split, w: gauge.x + gauge.w - split }, '2P ');
}

/** The box between the double-play banks of keys: the gauge both sides share. */
function drawCenter(draw: HUDDraw, rect: BeMusicRect, runtime: Runtime): void {
  glass(draw, rect);
  const value = String(Math.floor(clampPercent(runtime.gauge)));
  figure(draw, value, rect.x + rect.w / 2, rect.y + rect.h / 2, 12, { anchorX: 0.5, maxWidth: rect.w - 6 });
}

function drawFigure(draw: HUDDraw, rect: BeMusicRect, caption: string, value: string): void {
  glass(draw, rect);
  label(draw, caption, rect.x + 10, rect.y + 13, { maxWidth: rect.w - 20 });
  // A short double-play row keeps the figure right under its caption.
  const short = rect.h < 44;
  figure(draw, value, rect.x + rect.w - 10, rect.y + rect.h - (short ? 11 : 15.5), short ? 12 : 17, {
    anchorX: 1,
    maxWidth: rect.w - 20,
  });
}

/** The player and the pacemaker, three columns of light (now, the best record, the pacemaker) and the gaps. */
function drawGraph(
  draw: HUDDraw,
  { header, bars, footer }: NonNullable<CabinetLayout['graph']>,
  pace: ScorePace,
  runtime: Runtime,
): void {
  const { graphics } = draw;
  glass(draw, header);
  for (const [row, name, value] of [
    [0, runtime.secondPlayer ? '1P' : 'YOU', pace.exScore],
    [1, 'PACEMAKER', pace.target.exScore],
  ] as const) {
    const y = header.y + 15.5 + row * 24;
    label(draw, name, header.x + 10, y, { size: 8, maxWidth: header.w - 64 });
    figure(draw, String(value), header.x + header.w - 10, y, 12, {
      fill: row === 0 ? STAR : MIST,
      anchorX: 1,
      maxWidth: 48,
    });
  }

  glass(draw, bars);
  label(draw, 'MAX SCORE', bars.x + 10, bars.y + 12);
  const top = bars.y + 22;
  const bottom = bars.y + bars.h - 34;
  const height = bottom - top;
  const share = (score: number): number => (pace.max > 0 ? Math.max(0, Math.min(1, score / pace.max)) : 0);
  for (const [name, at] of RANK_LINES) {
    const y = bottom - at * height;
    hairline(graphics, bars.x + 6, y, bars.w - 12, STAR, 0.16);
    label(draw, name, bars.x + 10, y - 6, { fill: GOLD });
  }
  const gap = 6;
  const barW = (bars.w - 40 - gap * 2) / 3;
  const column = (index: number, full: number | undefined, now: number, color: number): void => {
    const x = bars.x + 34 + index * (barW + gap);
    if (full !== undefined) {
      const tall = share(full) * height;
      if (tall > 1) graphics.rect(x, bottom - tall, barW, tall).fill({ color, alpha: 0.12 });
    }
    const tall = Math.max(2, share(now) * height);
    const y = bottom - tall;
    graphics.rect(x, y, barW, tall).fill({ color, alpha: 0.72 });
    // It fills like a glass: brightest at its brim.
    graphics.rect(x, y, barW, Math.min(tall, 14)).fill({ color: STAR, alpha: 0.16 });
    graphics.rect(x, y, barW, 1.5).fill({ color: STAR, alpha: 0.9 });
  };
  hairline(graphics, bars.x + 26, bottom, bars.w - 34, STAR, 0.2);
  column(0, undefined, pace.exScore, draw.accent);
  if (pace.best) column(1, pace.best.exScore, pace.best.pace, AQUA);
  column(2, pace.target.exScore, pace.target.pace, ROSE);
  for (const [row, name, diff] of [
    [0, 'TARGET', pace.target.diff],
    [1, 'MY BEST', pace.best?.diff],
  ] as const) {
    const y = bottom + 11.5 + row * 13;
    label(draw, name, bars.x + 10, y, { size: 8, maxWidth: bars.w - 60 });
    figure(draw, diff === undefined ? '----' : formatScoreDiff(diff), bars.x + bars.w - 10, y, 9, {
      fill: diff === undefined ? DIM : diff >= 0 ? AQUA : RED,
      anchorX: 1,
    });
  }

  glass(draw, footer);
  label(draw, 'OPTION', footer.x + 10, footer.y + 13);
  // A source-qualified lane option shows its bare name (`lr2:S-RANDOM` as S-RANDOM, ADR 0019).
  label(draw, (runtime.random1P ?? 'OFF').replace(/^[^:]*:/, ''), footer.x + footer.w - 10, footer.y + 13, {
    size: 9,
    fill: MIST,
    anchorX: 1,
    maxWidth: footer.w - 70,
  });
  const boxY = footer.y + footer.h - 8 - 26;
  graphics.rect(footer.x + 8, boxY, footer.w - 16, 26).fill({ color: VOID, alpha: 0.3 });
  graphics
    .rect(footer.x + 8, boxY, footer.w - 16, 26)
    .stroke({ color: draw.accent, width: 1, alpha: 0.4, alignment: 1 });
  label(draw, formatPacemakerLabel(pace.target.label), footer.x + footer.w / 2, boxY + 13, {
    size: 9,
    fill: STAR,
    anchorX: 0.5,
    maxWidth: footer.w - 28,
  });
}

/**
 * The stage name, centred in its band, with the play-mode light and the ruleset on its ends, or in `controls` when the
 * band is too narrow for them.
 */
function drawStage(draw: HUDDraw, rect: BeMusicRect, runtime: Runtime, controls?: BeMusicRect): void {
  glass(draw, rect);
  if (controls) glass(draw, controls);
  const ends = controls ?? rect;
  const y = ends.y + ends.h / 2;
  const autoplay = runtime.autoplay === true;
  drawModeLight(draw, ends.x + 12, y, autoplay);
  label(draw, autoplay ? 'AUTO' : 'PLAY', ends.x + 22, y, { size: 8, fill: MIST, letterSpacing: 2 });
  label(
    draw,
    resolveStageLabel(runtime.course, runtime.practice).toUpperCase(),
    rect.x + rect.w / 2,
    rect.y + rect.h / 2,
    {
      size: 11,
      fill: STAR,
      letterSpacing: 3,
      anchorX: 0.5,
      maxWidth: controls ? rect.w - 20 : rect.w - 180,
    },
  );
  const ruleset = runtime.rulesetLabel?.toUpperCase();
  if (ruleset) label(draw, ruleset, ends.x + ends.w - 10, y, { size: 8, letterSpacing: 2, anchorX: 1, maxWidth: 70 });
}

function drawDifficulty(draw: HUDDraw, name: string, x: number, y: number, w: number, h: number, size: number): void {
  draw.graphics.rect(x, y, w, h).fill({ color: GOLD, alpha: 0.12 });
  draw.graphics.rect(x, y, w, h).stroke({ color: GOLD, width: 1, alpha: 0.6, alignment: 1 });
  label(draw, name, x + w / 2, y + h / 2, { size, fill: GOLD, letterSpacing: 1, anchorX: 0.5, maxWidth: w - 10 });
}

function levelText(runtime: Runtime): string {
  const level = runtime.chart?.playLevel;
  return level === undefined ? 'Lv.-' : `Lv.${level}`;
}

/** The player's plate (name, difficulty, level), the title and artist, and 2P's EX score in a two-player play. */
function drawPlayers(draw: HUDDraw, rect: BeMusicRect, runtime: Runtime): void {
  glass(draw, rect);
  const plateW = 116;
  const plateX = rect.x + 10;
  // A name keeps its case: a handle is spelled as its player chose.
  label(draw, runtime.playerName ?? 'PLAYER 1P', plateX, rect.y + 13, { maxWidth: plateW - 10 });
  const difficulty = resolveDifficultyName(runtime.chart);
  if (difficulty) drawDifficulty(draw, difficulty, rect.x + 8, rect.y + 28, 70, 14, 7);
  label(draw, levelText(runtime), rect.x + 86, rect.y + 35, {
    size: 9,
    fill: STAR,
    letterSpacing: 0,
    maxWidth: plateW - 84,
  });
  const second = runtime.secondPlayer;
  const titleW = rect.w - plateW * (second ? 2 : 1) - 12;
  const cx = rect.x + plateW + 4 + titleW / 2;
  drawSongInfo(runtime, (info) => [
    songLine(draw, info.chartTitle?.trim() || UNTITLED, cx, rect.y + 19, 14, { anchorX: 0.5, maxWidth: titleW }),
    songLine(draw, info.chartArtist, cx, rect.y + 38.5, 9, { anchorX: 0.5, maxWidth: titleW }),
  ]);
  if (second) {
    const x = rect.x + rect.w - 10;
    label(draw, second.name ?? 'PLAYER 2P', x, rect.y + 13, { anchorX: 1, maxWidth: plateW - 12 });
    figure(draw, `EX ${Math.max(0, second.exScore)}`, x, rect.y + 31, 10, {
      fill: MIST,
      anchorX: 1,
      maxWidth: plateW - 12,
    });
  }
}

/** The narrow double-play chart panel: title and artist over the difficulty, the level and the player's name. */
function drawChartStack(draw: HUDDraw, rect: BeMusicRect, runtime: Runtime, namesPlayer: boolean): void {
  glass(draw, rect);
  const inner = rect.w - 18;
  drawSongInfo(runtime, (info) => [
    songLine(draw, info.chartTitle?.trim() || UNTITLED, rect.x + 9, rect.y + 12.5, 12, { maxWidth: inner }),
    songLine(draw, info.chartArtist, rect.x + 9, rect.y + 28, 8, { maxWidth: inner }),
  ]);
  let x = rect.x + 8;
  const y = rect.y + 46;
  const difficulty = resolveDifficultyName(runtime.chart);
  if (difficulty) {
    drawDifficulty(draw, difficulty, x, y - 6, 58, 12, 6);
    x += 64;
  }
  label(draw, levelText(runtime), x, y, { fill: STAR, letterSpacing: 0 });
  if (namesPlayer && runtime.playerName) {
    const right = rect.x + rect.w - 9;
    label(draw, runtime.playerName, right, y, { size: 7, anchorX: 1, maxWidth: Math.max(20, right - (x + 46)) });
  }
}

const COUNT_COLORS = [STAR, GOLD, AQUA, VIOLET, RED, ROSE] as const;

/** The counts, FAST and SLOW, and where the last timed press landed between early and late. */
function drawJudge(draw: HUDDraw, rect: BeMusicRect, runtime: Runtime): void {
  const { graphics } = draw;
  glass(draw, rect);
  label(draw, runtime.secondPlayer ? '1P JUDGE' : 'JUDGE', rect.x + 10, rect.y + 12);
  // The player turned the judgement counts off: the panel keeps its name and nothing else.
  if (runtime.hidesJudgeCounts) return;
  const counts = [
    ['PG', runtime.perfect],
    ['GR', runtime.great],
    ['GD', runtime.good],
    ['BD', runtime.bad],
    ['PR', runtime.poor],
    ['CB', (runtime.bad ?? 0) + (runtime.poor ?? 0)],
  ] as const;
  const pitch = (rect.h - 24) / counts.length;
  const countW = Math.min(84, rect.w * 0.42);
  counts.forEach(([name, count], index) => {
    const y = rect.y + 26 + pitch * index;
    label(draw, name, rect.x + 10, y, { fill: COUNT_COLORS[index] });
    figure(draw, formatCount(count), rect.x + countW, y, 9, { anchorX: 1 });
  });
  const middle = rect.x + countW + (rect.w - countW - 40) / 2 + 6;
  for (const [row, name, color, count] of [
    [0, 'FAST', FAST_COLOR, runtime.fast],
    [1, 'SLOW', SLOW_COLOR, runtime.slow],
  ] as const) {
    const y = rect.y + 29.5 + row * 36;
    label(draw, name, middle, y, { fill: color, anchorX: 0.5 });
    figure(draw, formatCount(count), middle, y + 14.5, 11, { anchorX: 0.5 });
  }
  const x = rect.x + rect.w - 19;
  const meterTop = rect.y + 24;
  const meterBottom = rect.y + rect.h - 22;
  const middleY = (meterTop + meterBottom) / 2;
  label(draw, 'LATE', x, rect.y + 13, { size: 7, anchorX: 0.5 });
  label(draw, 'EARLY', x, rect.y + rect.h - 11.5, { size: 7, anchorX: 0.5 });
  graphics.rect(x - 1, meterTop, 2, meterBottom - meterTop).fill({ color: DIM, alpha: 0.35 });
  graphics.rect(x - 5, middleY - 0.5, 10, 1).fill({ color: STAR, alpha: 0.5 });
  const delta = runtime.lastJudgeDeltaMs;
  if (delta === undefined) return;
  const reach = Math.max(1, runtime.judgeWindows?.note.great.lateMs ?? 40);
  const y = middleY - (Math.max(-1, Math.min(1, delta / reach)) * (meterBottom - meterTop)) / 2;
  const color = delta > 0 ? SLOW_COLOR : delta < 0 ? FAST_COLOR : STAR;
  graphics.rect(x - 8, y - 3.5, 16, 7).fill({ color, alpha: 0.2 });
  graphics.rect(x - 6, y - 1.5, 12, 3).fill({ color, alpha: 1 });
}

function drawBPM(draw: HUDDraw, rect: BeMusicRect, runtime: Runtime): void {
  glass(draw, rect);
  const bpm = Math.round(runtime.bpm ?? 0);
  const cx = rect.x + rect.w / 2;
  const short = rect.h < 56;
  const ends = [
    ['MIN', runtime.minBPM ?? bpm, rect.x + 10, 0],
    ['MAX', runtime.maxBPM ?? bpm, rect.x + rect.w - 10, 1],
  ] as const;
  if (short) {
    figure(draw, String(bpm), cx, rect.y + 13, 16, { anchorX: 0.5, maxWidth: rect.w / 3 });
    label(draw, 'BPM', cx, rect.y + 29.5, { size: 8, anchorX: 0.5 });
  } else {
    figure(draw, String(bpm), cx, rect.y + 21, 18, { anchorX: 0.5, maxWidth: rect.w - 100 });
    label(draw, 'BPM', cx, rect.y + rect.h - 12, { anchorX: 0.5 });
  }
  for (const [name, value, x, anchorX] of ends) {
    label(draw, name, x, short ? rect.y + 10.5 : rect.y + rect.h - 24.5, { size: short ? 8 : 9, anchorX });
    figure(draw, String(Math.round(value)), x, short ? rect.y + 27 : rect.y + rect.h - 12, 9, {
      fill: MIST,
      anchorX,
      maxWidth: rect.w / 3 - 10,
    });
  }
}

/** The play tempo where a cabinet shows its effector: `OFF` at the chart's own speed. */
function drawTempo(draw: HUDDraw, rect: BeMusicRect, tempo: number): void {
  glass(draw, rect);
  const stacked = rect.w < 100;
  const middle = rect.y + rect.h / 2;
  label(draw, 'TEMPO', stacked ? rect.x + rect.w / 2 : rect.x + 10, stacked ? rect.y + 11 : middle, {
    anchorX: stacked ? 0.5 : 0,
  });
  const value = tempo === 1 ? 'OFF' : `x${tempo.toFixed(2)}`;
  const options = { fill: tempo === 1 ? STAR : GOLD, anchorX: stacked ? 0.5 : 1 };
  figure(
    draw,
    value,
    stacked ? rect.x + rect.w / 2 : rect.x + rect.w - 10,
    stacked ? rect.y + 27 : middle,
    11,
    options,
  );
}
