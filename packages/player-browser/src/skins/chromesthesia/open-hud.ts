import {
  STAGE_BGA_BAND,
  STAGE_SIDE_COLUMN,
  STAGE_WIDTH,
  type BeMusicGameplayLayout,
  type BeMusicRect,
} from '@be-music/player-skin-sdk';
import { GAUGE_PANEL, drawGauge, drawGaugePanels, drawSecondPlayerFigures, gaugeName, readGauge } from './gauge.ts';
import {
  HUD_MARGIN,
  UNTITLED,
  drawModeLight,
  drawRateFilament,
  drawSongInfo,
  figure,
  formatBPM,
  formatCount,
  formatEXRate,
  formatHiSpeed,
  formatRuleset,
  glass,
  hairline,
  label,
  shownRank,
  songLine,
  upright,
  veil,
  type HUDDraw,
  type Runtime,
} from './hud.ts';
import { PORTRAIT_HEADER_H, TALLY_HEIGHT, TOUCH_CORNER, resolveGaugeRect, resolvePortraitColumn } from './layout.ts';
import { DIM, FAST_COLOR, STAR, GOLD, JUDGE_COLORS, MIST, SLOW_COLOR } from './style.ts';

/** The HUDs of the stages without a cabinet: landscape touch play, and a phone held upright. */

const SCORE_PANEL = { x: STAGE_WIDTH - 16 - 340, y: GAUGE_PANEL.y, w: 340, h: 466 - GAUGE_PANEL.y } as const;
const SONG_PLATE = { x: 16, y: 420, w: STAGE_WIDTH - 32 - 340 - 12, h: 46 } as const;
/** The score panel's divider, from its left edge. */
const SCORE_DIVIDER = 200;
/** What the 2P player's figures take of the song plate. */
const SECOND_PLAYER_W = 200;
const HEADER_H = 34;

const TALLY = [
  ['PG', 'perfect', JUDGE_COLORS.PERFECT],
  ['GR', 'great', JUDGE_COLORS.GREAT],
  ['GD', 'good', JUDGE_COLORS.GOOD],
  ['BD', 'bad', JUDGE_COLORS.BAD],
  ['PR', 'poor', JUDGE_COLORS.POOR],
] as const;

/** The landscape touch HUD: gauges, song plate and score along the foot, the tally on the right, the header on top. */
export function drawTouchHUD(draw: HUDDraw, runtime: Runtime, layout: BeMusicGameplayLayout): void {
  drawGaugePanels(draw, runtime);
  drawSongPlate(draw, runtime);
  drawScorePanel(draw, runtime);
  if (!runtime.hidesJudgeCounts) drawTally(draw, runtime, layout.bga);
  drawHeader(draw, runtime, layout.mode === 'touch' ? TOUCH_CORNER - HUD_MARGIN : 0);
}

/** `inset` px on the left stay clear for the player's pause button; the right corner always does, for its menu. */
function drawHeader(draw: HUDDraw, runtime: Runtime, inset: number): void {
  const y = HEADER_H / 2;
  veil(draw.graphics, 0, 0, STAGE_WIDTH, HEADER_H);
  hairline(draw.graphics, 0, HEADER_H, STAGE_WIDTH, draw.accent, 0.3 + 0.3 * draw.pulse);
  const autoplay = runtime.autoplay === true;
  drawModeLight(draw, HUD_MARGIN + inset + 8, y, autoplay);
  label(draw, autoplay ? 'AUTO PLAY' : 'PLAY', HUD_MARGIN + inset + 22, y, {
    size: 10,
    fill: STAR,
    letterSpacing: 3,
  });
  // Label, then its value 40 px on; the pairs stand 96 px apart.
  label(draw, 'BPM', 172 + inset, y);
  figure(draw, formatBPM(runtime.bpm), 212 + inset, y, 14);
  label(draw, runtime.floatingHiSpeed ? 'FHS' : 'SPEED', 268 + inset, y);
  figure(draw, `x${formatHiSpeed(runtime)}`, 328 + inset, y, 14);
  label(draw, formatRuleset(runtime.rulesetLabel), STAGE_WIDTH - TOUCH_CORNER, y, {
    fill: MIST,
    letterSpacing: 3,
    anchorX: 1,
    maxWidth: 110,
  });
}

function drawSongPlate(draw: HUDDraw, runtime: Runtime): void {
  const { x, y } = SONG_PLATE;
  glass(draw, SONG_PLATE);
  drawSecondPlayerFigures(draw, runtime, SONG_PLATE);
  const maxWidth = SONG_PLATE.w - (runtime.secondPlayer !== undefined ? SECOND_PLAYER_W : 0) - 28;
  drawSongInfo(runtime, (info) => {
    const genre = info.chartGenre?.trim().toUpperCase();
    return [
      songLine(draw, genre, x + 14, y + 8.5, 8, { weight: '500', fill: DIM, letterSpacing: 1, maxWidth }),
      songLine(draw, info.chartTitle?.trim() || UNTITLED, x + 14, y + (genre ? 21 : 16), 15, { maxWidth }),
      songLine(draw, info.chartArtist, x + 14, y + 35.5, 10, { maxWidth }),
    ];
  });
}

function drawScorePanel(draw: HUDDraw, runtime: Runtime): void {
  const { x, y, w, h } = SCORE_PANEL;
  glass(draw, SCORE_PANEL);
  upright(draw.graphics, x + SCORE_DIVIDER, y + 14, h - 28, STAR, 0.2);
  const right = x + SCORE_DIVIDER - 14;
  label(draw, 'SCORE', x + 14, y + 18);
  figure(draw, formatCount(runtime.score), right, y + 32, 17, { anchorX: 1, maxWidth: 120 });
  label(draw, 'EX SCORE', x + 14, y + 59);
  const ex = `${formatCount(runtime.exScore)}/${formatCount(runtime.exScoreMax)}`;
  figure(draw, ex, right, y + 59, 8, { fill: MIST, anchorX: 1, maxWidth: 84 });
  label(draw, 'EX RATE', x + 14, y + 81);
  const rate = formatEXRate(runtime.exScore, runtime.exScoreMax);
  figure(draw, rate, right, y + 81, 8, { fill: MIST, anchorX: 1, maxWidth: 84 });
  drawRateFilament(draw, runtime, x + 14, y + 95, SCORE_DIVIDER - 28);
  const left = x + SCORE_DIVIDER + 14;
  label(draw, 'COMBO', left, y + 18);
  figure(draw, formatCount(runtime.combo), x + w - 12, y + 32, 14, { anchorX: 1, maxWidth: 80 });
  label(draw, 'MAX', left, y + 59);
  figure(draw, formatCount(runtime.maxCombo), x + w - 12, y + 59, 9, { fill: MIST, anchorX: 1, maxWidth: 60 });
  label(draw, 'RANK', left, y + 81);
  const rank = shownRank(runtime);
  label(draw, rank, x + w - 12, y + 81, { size: rank.length >= 3 ? 12 : 16, fill: GOLD, anchorX: 1, maxWidth: 46 });
}

function drawTally(draw: HUDDraw, runtime: Runtime, bga: BeMusicRect | undefined): void {
  const { x } = STAGE_SIDE_COLUMN;
  // Level with the monitor's top, or with the band it would stand in.
  const y = (bga && bga.h > 0 ? bga.y : STAGE_BGA_BAND.top) - 6;
  const w = STAGE_WIDTH - HUD_MARGIN - x;
  glass(draw, { x, y, w, h: TALLY_HEIGHT });
  TALLY.forEach(([name, key, color], row) => {
    const rowY = y + 20 + row * 26;
    draw.graphics.circle(x + 10, rowY, 4.5).fill({ color, alpha: 0.18 });
    draw.graphics.circle(x + 10, rowY, 1.8).fill({ color, alpha: 1 });
    label(draw, name, x + 18, rowY, { fill: color });
    figure(draw, formatCount(runtime[key]), x + w - 9, rowY, 9, { anchorX: 1, maxWidth: w - 46 });
  });
  const foot = y + 14 + TALLY.length * 26 + 4;
  hairline(draw.graphics, x + 8, foot - 6, w - 16, STAR, 0.22);
  for (const [row, name, color, count] of [
    [0, 'FAST', FAST_COLOR, runtime.fast],
    [1, 'SLOW', SLOW_COLOR, runtime.slow],
  ] as const) {
    const rowY = foot + 7 + row * 20;
    label(draw, name, x + 9, rowY, { fill: color });
    figure(draw, formatCount(count), x + w - 9, rowY, 9, { anchorX: 1, maxWidth: w - 52 });
  }
}

/** The portrait HUD: header, a column beside the monitor, and the gauge across the stage over the lanes. */
export function drawPortraitHUD(draw: HUDDraw, runtime: Runtime, layout: BeMusicGameplayLayout): void {
  const { plate, score, tally } = resolvePortraitColumn(layout.stage, layout.bga);
  drawPortraitGauge(draw, runtime, resolveGaugeRect(layout));
  drawPortraitPlate(draw, runtime, plate);
  drawPortraitScore(draw, runtime, score);
  drawPortraitTally(draw, runtime, tally);
  drawPortraitHeader(draw, runtime, layout.stage.width);
}

const PORTRAIT_LABEL = { size: 10, letterSpacing: 0.8 } as const;

function drawPortraitHeader(draw: HUDDraw, runtime: Runtime, width: number): void {
  const y = PORTRAIT_HEADER_H / 2;
  veil(draw.graphics, 0, 0, width, PORTRAIT_HEADER_H);
  hairline(draw.graphics, 0, PORTRAIT_HEADER_H, width, draw.accent, 0.3 + 0.3 * draw.pulse);
  const autoplay = runtime.autoplay === true;
  drawModeLight(draw, TOUCH_CORNER + 8, y, autoplay);
  label(draw, autoplay ? 'AUTO' : 'PLAY', TOUCH_CORNER + 22, y, { size: 10, fill: STAR, letterSpacing: 3 });
  label(draw, 'BPM', 190, y, PORTRAIT_LABEL);
  figure(draw, formatBPM(runtime.bpm), 230, y, 13);
  label(draw, runtime.floatingHiSpeed ? 'FHS' : 'SPEED', 300, y, PORTRAIT_LABEL);
  figure(draw, `x${formatHiSpeed(runtime)}`, 360, y, 13, { maxWidth: width - TOUCH_CORNER - 360 });
}

function drawPortraitGauge(draw: HUDDraw, runtime: Runtime, bar: BeMusicRect): void {
  const { value, cleared } = readGauge(runtime);
  veil(draw.graphics, bar.x - 4, bar.y - 24, bar.w + 8, bar.h + 28);
  const y = bar.y - 11;
  label(draw, `${formatRuleset(runtime.rulesetLabel)} · ${gaugeName(runtime)}`, bar.x, y, {
    ...PORTRAIT_LABEL,
    maxWidth: bar.w - 60,
  });
  figure(draw, `${Math.round(value)}%`, bar.x + bar.w, y, 12, { fill: cleared ? GOLD : STAR, anchorX: 1 });
  drawGauge(draw.graphics, runtime, bar);
}

function drawPortraitPlate(draw: HUDDraw, runtime: Runtime, plate: BeMusicRect): void {
  glass(draw, plate);
  const x = plate.x + 10;
  const maxWidth = plate.w - 20;
  drawSongInfo(runtime, (info) => [
    songLine(draw, info.chartGenre?.trim().toUpperCase() || 'NOW PLAYING', x, plate.y + 12, 10, {
      weight: '500',
      fill: DIM,
      letterSpacing: 1,
      maxWidth,
    }),
    songLine(draw, info.chartTitle?.trim() || UNTITLED, x, plate.y + 28, 14, { maxWidth }),
    songLine(draw, info.chartArtist, x, plate.y + 45.5, 10, { maxWidth }),
  ]);
}

function drawPortraitScore(draw: HUDDraw, runtime: Runtime, score: BeMusicRect): void {
  glass(draw, score);
  const divider = score.x + Math.round(score.w * 0.56);
  upright(draw.graphics, divider, score.y + 10, score.h - 20, STAR, 0.2);
  const left = score.x + 10;
  label(draw, 'SCORE', left, score.y + 14, PORTRAIT_LABEL);
  figure(draw, formatCount(runtime.score), divider - 10, score.y + 30, 16, {
    anchorX: 1,
    maxWidth: divider - score.x - 20,
  });
  label(draw, 'EX', left, score.y + 50, PORTRAIT_LABEL);
  figure(draw, `${formatCount(runtime.exScore)}/${formatCount(runtime.exScoreMax)}`, divider - 10, score.y + 50, 10, {
    fill: MIST,
    anchorX: 1,
    maxWidth: divider - score.x - 44,
  });
  drawRateFilament(draw, runtime, left, score.y + score.h - 9, divider - 10 - left);
  const right = score.x + score.w - 10;
  label(draw, 'COMBO', divider + 10, score.y + 14, PORTRAIT_LABEL);
  figure(draw, formatCount(runtime.combo), right, score.y + 30, 14, { anchorX: 1, maxWidth: right - divider - 10 });
  label(draw, 'RANK', divider + 10, score.y + 50, PORTRAIT_LABEL);
  const rank = shownRank(runtime);
  label(draw, rank, right, score.y + 50, { size: rank.length >= 3 ? 11 : 14, fill: GOLD, anchorX: 1, maxWidth: 40 });
}

function drawPortraitTally(draw: HUDDraw, runtime: Runtime, tally: BeMusicRect): void {
  glass(draw, tally);
  // The player turned the judgement counts off: the panel stays, empty.
  if (runtime.hidesJudgeCounts) return;
  const cells = [
    ...TALLY.map(([name, key, color]) => [name, color, runtime[key]] as const),
    ['FAST', FAST_COLOR, runtime.fast] as const,
    ['SLOW', SLOW_COLOR, runtime.slow] as const,
    ['MAX', MIST, runtime.maxCombo] as const,
  ];
  const cellW = (tally.w - 12) / 4;
  cells.forEach(([name, color, count], index) => {
    const x = tally.x + 6 + (index % 4) * cellW;
    const y = tally.y + 12 + Math.floor(index / 4) * 28;
    label(draw, name, x + 4, y, { ...PORTRAIT_LABEL, fill: color });
    figure(draw, formatCount(count), x + cellW - 4, y + 13, 11, { anchorX: 1, maxWidth: cellW - 8 });
  });
}
