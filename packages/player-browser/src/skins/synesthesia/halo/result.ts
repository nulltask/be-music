import { haloPalette, type HaloPalette, CORAL, DIM as MUTED, PEARL } from './palette.ts';
import {
  easeOutCubic,
  formatChartLength,
  resolveResultCourseCard,
  resolveResultCourseScroll,
  resolveResultLamp,
  resolveResultPlayTag,
  resolveResultTrackRows,
  resolveResultVerdict,
  rollUpValue,
  stageProgress,
  type BeMusicRect,
  type ResultCourseCard,
} from '@be-music/player-skin-sdk';
import { Container, Graphics } from 'pixi.js';
import type { PixiResultFrame, PixiResultSkin, SkinTextOptions } from '../../pixi-kit/index.ts';
import { synesthesiaText } from '../copy.ts';
import { addSynesthesiaText } from '../figures.ts';
import { filament } from '../result.ts';
import { SYN_DISPLAY_FONT, SYN_TEXT_FONT } from '../style.ts';
import { HaloField } from './field.ts';
import { stationaryLabel } from './labels.ts';

const ENTRANCE_MS = 1400;

const fields = new WeakMap<Container, HaloField>();

function fieldFor(backdrop: Container): HaloField {
  let field = fields.get(backdrop);
  if (!field) {
    field = new HaloField();
    fields.set(backdrop, field);
    backdrop.addChild(field.view);
  }
  return field;
}

function text(root: Container, value: string, x: number, y: number, options: SkinTextOptions = {}): void {
  addSynesthesiaText(root, value, x, y, {
    fontFamily: SYN_TEXT_FONT,
    weight: '500',
    fill: MUTED,
    anchorY: 0.5,
    size: 10,
    letterSpacing: 1.2,
    ...options,
  });
}

function figure(root: Container, value: string, x: number, y: number, options: SkinTextOptions): void {
  text(root, value, x, y, { fontFamily: SYN_DISPLAY_FONT, fill: PEARL, letterSpacing: 0, ...options });
}

function panel(root: Container, colors: HaloPalette, { x, y, w, h }: BeMusicRect): Graphics {
  const g = root.addChild(new Graphics());
  g.roundRect(x, y, w, h, 14)
    .fill({ color: colors.panel, alpha: 0.88 })
    .stroke({ color: colors.primary, width: 0.8, alpha: 0.23 });
  return g;
}

/** The particle ring frames the grade. The track and its figures sit alongside it, or below it on the tall stage. */
export const haloResultSkin: PixiResultSkin = {
  entranceMs: ENTRANCE_MS,
  render(frame) {
    const colors = haloPalette(frame.settings);
    const { designWidth: width, designHeight: height, layer, effects } = frame;
    const tall = height > width;
    const margin = tall ? 20 : 26;
    const inner = width - 2 * margin;
    const gap = 12;
    const elapsed = effects === 'off' ? Infinity : frame.elapsedMs;
    const roll = stageProgress(elapsed, 200, ENTRANCE_MS - 200);
    const reveal = easeOutCubic(stageProgress(elapsed, 360, 700));
    const cx = tall ? width / 2 : margin + Math.round(inner * 0.16);
    const cy = tall ? 175 : 166;
    const radius = tall ? 105 : Math.min(100, (cx - margin) * 0.85);
    // The Pixi kit destroys the persistent backdrop and its children with this screen.
    fieldFor(frame.backdrop).update(
      width,
      height,
      frame.nowMs / 1000,
      0.24 + 3 * reveal * (1 - reveal),
      effects,
      cx,
      cy,
      radius,
      colors,
    );
    drawGrade(colors, frame, cx, cy, radius, reveal, roll);
    drawHeader(colors, frame, margin);
    const detailsX = tall ? margin : 2 * cx;
    drawDetails(colors, frame, { x: detailsX, y: tall ? 322 : 64, w: width - margin - detailsX, h: 202 }, roll);

    const top = tall ? 544 : 290;
    const judgesW = tall ? inner : Math.round((inner - 2 * gap) / 3);
    const judgesH = tall ? 136 : height - top - margin;
    drawJudgments(colors, frame, { x: margin, y: top, w: judgesW, h: judgesH }, roll);
    const x = tall ? margin : margin + judgesW + gap;
    const y = tall ? top + judgesH + gap : top;
    const w = (width - margin - x - gap) / 2;
    const h = height - margin - y;
    drawHistory(colors, frame, { x, y, w, h }, 'gauge', roll);
    drawHistory(colors, frame, { x: x + w + gap, y, w, h }, 'score', roll);
    layer.alpha = easeOutCubic(stageProgress(elapsed, 0, 400));
  },
};

function drawHeader(colors: HaloPalette, { layer, result, designWidth }: PixiResultFrame, margin: number): void {
  const g = layer.addChild(new Graphics());
  const color = result.cleared ? colors.primary : CORAL;
  const y = 27;
  g.circle(margin + 6, y, 6).stroke({ color, width: 1, alpha: 0.55 });
  g.circle(margin + 6, y, 2.5).fill(color);
  const verdict = resolveResultVerdict(result);
  text(layer, verdict, margin + 23, y, { size: 14, letterSpacing: 2, fill: color, maxWidth: 136 });
  const lamp = resolveResultLamp(result);
  const tag = resolveResultPlayTag(result);
  let right = designWidth - margin;
  const badge = (value: string, fill: number, w: number) => {
    g.roundRect(right - w, y - 11, w, 22, 11)
      .fill({ color: fill, alpha: 0.1 })
      .stroke({ color: fill, width: 0.8, alpha: 0.45 });
    text(layer, value, right - w / 2, y, { fill, anchorX: 0.5, letterSpacing: 1, maxWidth: w - 12 });
    right -= w + 8;
  };
  if (tag) badge(tag, colors.accent, 82);
  if (result.fromReplay) badge('REPLAY', MUTED, 64);
  if (lamp === 'PERFECT' || lamp === 'FULL COMBO') badge(lamp, colors.secondary, 94);
  const start = margin + (verdict === 'FAILED' ? 108 : 170);
  if (right > start + 18) g.rect(start, y, right - start, 0.8).fill({ color: colors.primary, alpha: 0.2 });
}

function drawGrade(
  colors: HaloPalette,
  frame: PixiResultFrame,
  cx: number,
  cy: number,
  radius: number,
  reveal: number,
  roll: number,
): void {
  const { layer, rankLabel } = frame;
  const color = rankLabel === 'AAA' || rankLabel === 'AA' ? colors.secondary : colors.primary;
  const rate = frame.ratePercent * easeOutCubic(roll);
  const g = layer.addChild(new Graphics());
  const r = Math.round(radius * 0.71);
  g.circle(cx, cy, r)
    .fill({ color: colors.base, alpha: 0.62 })
    .stroke({ color: colors.primary, width: 1, alpha: 0.18 });
  if (rate > 0) {
    const start = -Math.PI / 2;
    const end = start + (Math.min(100, rate) / 100) * 2 * Math.PI;
    // Pixi connects an arc to the previous pen position, including the origin on a fresh path.
    g.moveTo(cx, cy - r)
      .arc(cx, cy, r, start, end)
      .stroke({ color, width: 1.25, alpha: 0.85 });
    g.circle(cx + r * Math.cos(end), cy + r * Math.sin(end), 2.5).fill(color);
  }
  text(layer, 'DJ LEVEL', cx, cy - r * 0.54, { anchorX: 0.5, letterSpacing: 1.8 });
  figure(layer, rankLabel, cx, cy + (1 - reveal) * 6, {
    size: Math.round(Math.min(1, radius / 100) * (rankLabel.length === 3 ? 38 : 46)),
    fill: PEARL,
    anchorX: 0.5,
    alpha: reveal,
    dropShadow: { color, distance: 0, blur: 9, alpha: 0.45 },
  });
  figure(layer, `${rate.toFixed(2)}%`, cx, cy + r * 0.55, { size: 14, fill: color, anchorX: 0.5, maxWidth: r * 1.4 });
}

function drawDetails(colors: HaloPalette, frame: PixiResultFrame, { x, y, w, h }: BeMusicRect, roll: number): void {
  const { layer, result } = frame;
  const { chart, secondPlayer } = result;
  const course = resolveResultCourseCard(result);
  const copy = synesthesiaText(frame.lang);
  const title = course ? course.title || copy.untitledCourse : chart.title || copy.untitledChart;
  text(layer, course?.kind ?? (chart.genre || 'TRACK'), x, y, { fill: colors.primary, letterSpacing: 2, maxWidth: w });
  const size = stationaryLabel(title, w, 25) === title ? 25 : 17;
  text(layer, stationaryLabel(title, w * 1.15, size), x, y + 31, { fill: PEARL, size, letterSpacing: 0, maxWidth: w });
  const pitch = w / 4;
  if (course) {
    drawCourse(colors, frame, course, x, y + 56, w);
  } else {
    text(layer, chart.artist ?? '', x, y + 58, { size: 13, letterSpacing: 0.2, maxWidth: w });
    const facts = resolveResultTrackRows(result);
    if (secondPlayer) {
      facts.push(
        { label: '2P EX', value: `${secondPlayer.score.exScore}/${secondPlayer.score.total * 2}` },
        { label: '2P GAUGE', value: `${Math.round(secondPlayer.gauge)}%` },
      );
    }
    // On a battle result the short mode, level and tempo give the combo breaks and 2P score more room.
    const units = secondPlayer ? [14, 12, 12, 24, 21, 17] : [25, 25, 25, 25];
    let left = x;
    facts.forEach(({ label, value }, index) => {
      const factW = (w * units[index]!) / 100;
      text(layer, label, left, y + 96, { maxWidth: factW - 8, letterSpacing: 0.7 });
      figure(layer, value, left, y + 119, { size: 14, maxWidth: factW - 8 });
      left += factW;
    });
  }
  layer
    .addChild(new Graphics())
    .rect(x, y + 144, w, 0.8)
    .fill({ color: colors.primary, alpha: 0.25 });
  const metrics = [
    ['SCORE', String(rollUpValue(result.score.score, roll)), PEARL],
    ['MAX COMBO', String(rollUpValue(result.maxCombo, roll)), colors.secondary],
    ['PLAY TIME', formatChartLength(result.playSeconds * easeOutCubic(roll)), PEARL],
    ['NOTES', String(rollUpValue(result.score.total, roll)), PEARL],
  ] as const;
  metrics.forEach(([label, value, fill], index) => {
    const left = x + index * pitch;
    text(layer, label, left, y + h - 37, { maxWidth: pitch - 8 });
    figure(layer, value, left, y + h - 10, { size: 19, fill, maxWidth: pitch - 8 });
  });
}

/** Two rows of stage pairs, scrolling with the scene clock even after skipping the entrance. */
function drawCourse(
  colors: HaloPalette,
  frame: PixiResultFrame,
  course: ResultCourseCard,
  x: number,
  y: number,
  w: number,
): void {
  const { layer, shownMs } = frame;
  const copy = synesthesiaText(frame.lang);
  text(layer, course.detail, x, y, { size: 11, fill: colors.secondary, maxWidth: w });
  const pitch = 34;
  const top = y + 12;
  const height = pitch * 2;
  const column = (w + 20) / 2;
  const overflow = Math.ceil(course.stages.length / 2) * pitch - height;
  const scroll = resolveResultCourseScroll(overflow, shownMs);
  const list = layer.addChild(new Container());
  list.label = 'halo-result/course-stages';
  list.y = -scroll.offsetPx;
  list.alpha = scroll.alpha;
  if (overflow > 0) list.mask = layer.addChild(new Graphics().rect(x - 1, top, w + 2, height).fill(PEARL));
  course.stages.forEach((stage, index) => {
    const left = x + (index % 2) * column;
    const rowY = top + Math.floor(index / 2) * pitch;
    if (rowY + pitch <= top + scroll.offsetPx || rowY >= top + scroll.offsetPx + height) return;
    const row = list.addChild(new Container());
    row.alpha = stage.played ? 1 : 0.4;
    const middle = rowY + 10;
    figure(row, String(stage.stage).padStart(2, '0'), left, middle, { fill: colors.primary, maxWidth: 20 });
    text(row, stage.title || copy.untitledChart, left + 25, middle, {
      size: 12,
      fill: PEARL,
      letterSpacing: 0,
      maxWidth: column - 82,
    });
    figure(row, stage.level, left + column - 20, middle, { size: 11, anchorX: 1, maxWidth: 30 });
    if (stage.artist) text(row, stage.artist, left + 25, rowY + 24, { letterSpacing: 0, maxWidth: column - 45 });
  });
}

function drawJudgments(colors: HaloPalette, { layer, result }: PixiResultFrame, box: BeMusicRect, roll: number): void {
  const { x, y, w, h } = box;
  const g = panel(layer, colors, box);
  const { score } = result;
  const rows = [
    ['PGREAT', score.perfect, colors.primary],
    ['GREAT', score.great, colors.secondary],
    ['GOOD', score.good, colors.accent],
    ['BAD', score.bad, MUTED],
    ['POOR', score.poor, CORAL],
  ] as const;
  text(layer, 'JUDGEMENT', x + 16, y + 19);
  rows.forEach(([name, count, color], index) => {
    const middle = y + 41 + ((h - 60) * index) / 4;
    const barW = w - 148;
    const share = Math.min(1, count / Math.max(1, score.total)) * easeOutCubic(roll);
    text(layer, name, x + 16, middle, { fill: color, letterSpacing: 0.6 });
    g.roundRect(x + 78, middle - 1.5, barW, 3, 1.5).fill({ color: MUTED, alpha: 0.16 });
    if (share > 0) g.roundRect(x + 78, middle - 1.5, Math.max(2, barW * share), 3, 1.5).fill(color);
    figure(layer, String(rollUpValue(count, roll)), x + w - 16, middle, { size: 12, anchorX: 1, maxWidth: 48 });
  });
}

function drawHistory(
  colors: HaloPalette,
  { layer, result }: PixiResultFrame,
  box: BeMusicRect,
  kind: 'gauge' | 'score',
  roll: number,
): void {
  const { x, y, w, h } = box;
  const g = panel(layer, colors, box);
  const gauge = kind === 'gauge';
  const color = gauge ? (result.cleared ? colors.primary : CORAL) : colors.accent;
  const max = Math.max(0, result.score.total * 2);
  const label = gauge ? `${(result.gaugeType ?? 'GROOVE').toUpperCase()} GAUGE` : 'EX SCORE';
  const value = gauge
    ? `${rollUpValue(Math.round(result.gauge), roll)}%`
    : `${rollUpValue(result.score.exScore, roll)} / ${max}`;
  text(layer, label, x + 16, y + 19, { maxWidth: w - 32 });
  figure(layer, value, x + 16, y + 46, { size: 21, fill: color, maxWidth: w - 32 });
  // Switching graphs does not change the played gauge or its final value.
  if (gauge && result.gaugeGraphType) {
    text(layer, `${result.gaugeGraphType.toUpperCase()} GRAPH`, x + w - 16, y + 46, {
      anchorX: 1,
      maxWidth: w - 120,
      letterSpacing: 0.6,
    });
  }
  const graphW = w - 32;
  const graphH = h - 90;
  const top = y + 70;
  for (let i = 0; i < 4; i++) {
    g.rect(x + 16, top + (graphH * i) / 4, graphW, 0.7).fill({ color: MUTED, alpha: 0.16 });
  }
  const points = gauge
    ? result.gaugeHistory.map((sample) => ({ x: sample.progress, y: sample.value / 100 }))
    : result.scoreHistory.map((sample) => ({ x: sample.progress, y: max > 0 ? sample.exScore / max : 0 }));
  filament(g, x + 16, top, graphW, graphH, points, color, easeOutCubic(roll));
}
