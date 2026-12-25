import {
  CLEAR_LAMP_COLORS,
  describeChartUnavailability,
  describeCourseCard,
  folderLampRows,
  formatPlayVariantLabel,
  resolveChartRowFacts,
  resolveChartStats,
  resolveDifficultyName,
  type BeMusicFolderLamps,
  type BestRecordSummary,
  type ChartScoreboardSummary,
  type LibraryChart,
} from '@be-music/player-skin-sdk';
import { Container, Graphics } from 'pixi.js';
import { type PixiSelectFrame, type SkinTextOptions } from '../pixi-kit/index.ts';
import { canStartFocusedEntry, focusedBestRecord, focusedFolder, focusedScoreboard } from './select-model.ts';
import type { ScreenText } from './copy.ts';
import type { ClearLamps } from './lamps.ts';
import type { Entrances } from './motion.ts';
import type { CardLayout } from './select-layout.ts';
import { AZURE, DIM, DISPLAY_FONT, GOLD, MIST, STAR, VOID } from './style.ts';
import { addText, caption, display, leftOf, rightOf } from './text.ts';
import type { TouchSurface } from './touch.ts';

/** What the select screen draws its pieces with. */
export interface SelectDraw {
  readonly frame: PixiSelectFrame;
  /** Shapes behind this piece's text. */
  readonly shapes: Graphics;
  /** Where the piece's text goes. */
  readonly root: Container;
  readonly lamps: ClearLamps;
  readonly touch: TouchSurface;
  readonly entrances: Entrances;
  readonly copy: ScreenText;
  readonly accent: number;
}

/** How long the card's lines take to slide into place after a step of the cursor, ms. */
const SETTLE_MS = 200;
/** Red enough to be read as trouble, light enough to be read at all. */
const TROUBLE = 0xff9b9b;

/** What is under the cursor, in words. */
interface CardText {
  readonly title: string;
  readonly detail: string;
  /** Why the chart cannot be played, in place of its artist. */
  readonly trouble: boolean;
  readonly lamps: BeMusicFolderLamps | undefined;
}

function describeFocus(frame: PixiSelectFrame, copy: ScreenText): CardText {
  const { focusedChart: chart, focusedCourse } = frame;
  if (chart !== undefined) {
    const obstacle = describeChartUnavailability(chart, frame.lang);
    return {
      title: chart.title,
      detail: obstacle ?? (chart.artist || chart.subtitle || ''),
      trouble: obstacle !== undefined,
      lamps: undefined,
    };
  }
  if (focusedCourse !== undefined) {
    const course = describeCourseCard(focusedCourse, frame.courseBestRecord?.(focusedCourse), frame.lang);
    return { title: course.title, detail: course.detail, trouble: false, lamps: undefined };
  }
  const folder = focusedFolder(frame);
  return {
    title: folder?.title ?? copy.noChartSelected,
    detail: folder?.detail ?? '',
    trouble: false,
    lamps: folder?.lamps,
  };
}

/** The info card: what is under the cursor, the player's best on it, and what can be done with it. */
export function drawSelectCard(draw: SelectDraw, layout: CardLayout): void {
  const { frame, shapes, root, accent, copy } = draw;
  const { card, pad, labelSize, textSize } = layout;
  const { focusedChart: chart, entries } = frame;
  const left = card.x + pad;
  const width = card.w - pad * 2;
  const focus = describeFocus(frame, copy);
  // Each line starts a little further out than the one above, so the card reads top to bottom as it settles.
  const line = (text: string, y: number, step: number, options: SkinTextOptions): void => {
    const node = new Container();
    addText(node, text, left, y, options);
    root.addChild(node);
    draw.entrances.add(node, frame.cursorChangedAt + step * 24, SETTLE_MS, 12 + step * 8);
  };
  const chip = README_W[labelSize === 9 ? 0 : 1];
  const genre = chart ? (chart.genre?.trim() || '----').toUpperCase() : undefined;
  if (genre) {
    line(genre, layout.genreY, 0, {
      size: labelSize,
      weight: '500',
      fill: accent,
      letterSpacing: 2,
      maxWidth: width - chip - 10,
    });
  }
  line(focus.title, layout.titleY, 1, { size: 18, weight: '500', maxWidth: width });
  if (focus.detail) {
    line(focus.detail, layout.artistY, 2, {
      size: textSize,
      weight: focus.trouble ? '500' : '300',
      fill: focus.trouble ? TROUBLE : MIST,
      maxWidth: width,
    });
  }
  if (chart) {
    drawButton(draw, 'readme', 'README', { x: left + width - chip, y: layout.genreY - 9, w: chip, h: 18 }, 8, {
      action: frame.hasReadme === true ? frame.actions.toggleReadme : undefined,
      margin: 4,
    });
  }
  shapes.rect(left, layout.ruleY, width, 1).fill({ color: accent, alpha: 0.4 });

  const position =
    entries.length > 0 ? `${Math.min(frame.selectedIndex + 1, entries.length)} / ${entries.length}` : '0 / 0';
  const positionY = focus.lamps ? layout.folderPositionY : layout.fileY;
  const place = addText(root, position, left + width, positionY, {
    ...display(labelSize, MIST),
    letterSpacing: 1,
    anchorX: 1,
  });
  if (focus.lamps) {
    drawFolderLamps(draw, focus.lamps, left, layout.factsY, width, layout.labelSize - 1);
  } else {
    drawFacts(draw, layout, chart, left, width);
    if (chart?.fileLabel) {
      addText(root, chart.fileLabel, left, layout.fileY, {
        size: labelSize,
        weight: '300',
        fill: DIM,
        maxWidth: width - place.width - 14,
      });
    }
  }
  if (chart !== undefined || frame.focusedCourse !== undefined) {
    drawBestRecord(draw, focusedBestRecord(frame), focusedScoreboard(frame), left, layout.recordY, width, labelSize);
  }
  drawButtons(draw, layout, left, width);
}

/** Widths of the README button on the two stages. */
const README_W = [58, 64] as const;

/** Mode, tempo and level side by side, then the difficulty and the judge rank. */
function drawFacts(
  { shapes, root, accent }: SelectDraw,
  { factsY, factsH, difficultyY, labelSize }: CardLayout,
  chart: LibraryChart | undefined,
  left: number,
  width: number,
): void {
  const tempo =
    chart?.catalogStats !== undefined
      ? resolveChartRowFacts(chart).bpm
      : chart?.bpm !== undefined
        ? String(Math.round(chart.bpm))
        : '-';
  const level = chart?.playLevel !== undefined ? String(chart.playLevel) : '-';
  const facts = [
    ['MODE', chart ? formatPlayVariantLabel(chart) : '-', STAR],
    ['BPM', tempo, STAR],
    ['LEVEL', level, GOLD],
  ] as const;
  // Mode needs the most room, level the least.
  const starts = [0, 0.4, 0.74, 1];
  shapes.rect(left, factsY, width, factsH).fill({ color: VOID, alpha: 0.55 });
  facts.forEach(([name, value, fill], index) => {
    const x = left + width * starts[index]!;
    const room = width * (starts[index + 1]! - starts[index]!);
    shapes.rect(x, factsY, 2, factsH).fill({ color: index === 2 ? GOLD : accent, alpha: 0.75 });
    addText(root, name, x + 11, factsY + 11, caption(DIM, labelSize));
    addText(root, value, x + 11, factsY + factsH - 13, { ...display(14, fill), maxWidth: room - 18 });
  });

  const difficulty = resolveDifficultyName(chart) ?? '-';
  const plateW = 108;
  shapes.rect(left, difficultyY - 8, plateW, 16).fill({ color: GOLD, alpha: chart ? 0.92 : 0.12 });
  addText(root, difficulty, left + plateW / 2, difficultyY, {
    ...caption(chart ? VOID : DIM, labelSize),
    anchorX: 0.5,
    maxWidth: plateW - 12,
  });
  const rank = addText(root, chart ? resolveChartStats(chart).judgeRank : '-', left + width, difficultyY, {
    ...display(labelSize),
    letterSpacing: 1,
    anchorX: 1,
  });
  addText(root, 'JUDGE', left + width - rank.width - 9, difficultyY, { ...caption(DIM, labelSize), anchorX: 1 });
}

/** Height of the best-record strip: two lines of the player's own, one of the Scoreboard's. */
const RECORD_H = 58;

/**
 * The best on the focused chart or course: its lamp along the edge, then the lamp's name, plays and DJ level; the score,
 * its rate, misses and combo; and what the Scoreboard knows. `NO PLAY` and dashes without one.
 */
function drawBestRecord(
  { frame, shapes, root, lamps }: SelectDraw,
  record: BestRecordSummary | undefined,
  scoreboard: ChartScoreboardSummary | undefined,
  x: number,
  y: number,
  width: number,
  size: number,
): void {
  shapes.rect(x, y, width, RECORD_H).fill({ color: VOID, alpha: 0.55 });
  const lamp = record?.lamp ?? 'NO_PLAY';
  const played = lamp !== 'NO_PLAY';
  lamps.add(root, lamp, x, y, RECORD_H);
  const left = x + 12;
  const right = x + width - 10;
  const label: SkinTextOptions = { ...caption(DIM, size), letterSpacing: 1 };
  const value = display(size);

  const top = y + 13;
  const ranked = record?.rank !== undefined;
  const rank = addText(root, record?.rank ?? '-', right, top, {
    ...display(size + 6, ranked ? GOLD : DIM),
    anchorX: 1,
  });
  const playsRight = right - rank.width - 12;
  const plays = addText(root, String(record?.playCount ?? 0), playsRight, top, { ...value, fill: MIST, anchorX: 1 });
  const playsLabel = addText(root, 'PLAYS', leftOf(plays) - 6, top, { ...label, anchorX: 1 });
  const name = addText(root, record?.lampLabel ?? 'NO PLAY', left, top, {
    ...display(size + 2, played ? STAR : DIM),
    letterSpacing: 2,
    maxWidth: Math.max(24, leftOf(plays) - playsLabel.width - 16 - left),
  });
  if (played) lamps.light(name, lamp);

  const middle = y + 30;
  let at = left;
  const facts = [
    ['EX', record?.exScore],
    ['', record?.rateLabel],
    ['BP', record?.missCount],
    ['COMBO', record?.maxCombo],
  ] as const;
  for (const [title, figure] of facts) {
    if (title === '' && figure === undefined) continue;
    const titleW = title === '' ? 0 : addText(root, title, at, middle, label).width + 5;
    const node = addText(root, figure === undefined ? '-' : String(figure), at + titleW, middle, {
      ...value,
      fill: title === '' ? MIST : STAR,
      maxWidth: Math.max(8, right - at - titleW),
    });
    at = rightOf(node) + (title === 'EX' ? 8 : 14);
  }

  if (scoreboard === undefined || frame.focusedChart === undefined) return;
  const foot = y + 46;
  const words: SkinTextOptions = { size, fill: MIST };
  const standing = [scoreboard.standing, scoreboard.clearRate].filter((part) => part !== undefined).join(' · ');
  const standingW = standing ? addText(root, standing, right, foot, { ...words, anchorX: 1 }).width : 0;
  if (scoreboard.rivalName === undefined) return;
  // The score follows the rival's name; the name gives way, never the score.
  const score = addText(root, scoreboard.rivalScore ?? '', left, foot, { ...words, fill: STAR, weight: '500' });
  const room = Math.max(16, right - standingW - 12 - left - score.width - 5);
  const rival = addText(root, scoreboard.rivalName, left, foot, { ...words, maxWidth: room });
  score.x = left + Math.min(rival.width, room) + 5;
}

/** Height of the folder's lamps: the room a chart's facts take. */
const FOLDER_LAMPS_H = 138;

/** The player's lamps in the focused folder: a bar split by lamp, best first, then each lamp and its count. */
function drawFolderLamps(
  { shapes, root }: SelectDraw,
  lamps: BeMusicFolderLamps,
  x: number,
  y: number,
  width: number,
  size: number,
): void {
  shapes.rect(x, y, width, FOLDER_LAMPS_H).fill({ color: VOID, alpha: 0.55 });
  const rows = folderLampRows(lamps);
  const barX = x + 10;
  const barW = width - 20;
  shapes.rect(barX, y + 10, barW, 8).fill({ color: DIM, alpha: 0.22 });
  let at = barX;
  for (const { lamp, count } of [...rows].reverse()) {
    if (lamp === undefined || lamps.total <= 0) continue;
    const part = (barW * count) / lamps.total;
    if (part > 0) shapes.rect(at, y + 10, part, 8).fill({ color: CLEAR_LAMP_COLORS[lamp] });
    at += part;
  }
  const gutter = 14;
  const columnW = (barW - gutter) / 2;
  const perColumn = Math.ceil(rows.length / 2);
  rows.forEach(({ lamp, label, count }, index) => {
    const left = barX + (index < perColumn ? 0 : columnW + gutter);
    const rowY = y + 33 + (index % perColumn) * 17;
    if (lamp !== undefined) shapes.rect(left, rowY - 4, 3, 8).fill({ color: CLEAR_LAMP_COLORS[lamp] });
    const look = display(size, count > 0 ? MIST : DIM);
    addText(root, label, left + 9, rowY, { ...look, maxWidth: columnW - 45 });
    addText(root, String(count), left + columnW, rowY, { ...look, fill: count > 0 ? STAR : DIM, anchorX: 1 });
  });
}

/** PLAY, PRACTICE and AUTO across the card. */
function drawButtons(draw: SelectDraw, layout: CardLayout, left: number, width: number): void {
  const { frame, shapes, root, accent, touch } = draw;
  const { buttonsY: y, buttonsH: h, buttonW, labelSize } = layout;
  const gap = 6;
  const [playW, practiceW] = buttonW;
  const ready = canStartFocusedEntry({ chart: frame.focusedChart, course: frame.focusedCourse });
  const play = { x: left, y, w: playW, h };
  shapes.rect(play.x, play.y, play.w, play.h).fill({ color: ready ? accent : DIM, alpha: ready ? 1 : 0.1 });
  addText(root, 'PLAY', play.x + play.w / 2 + 3, y + h / 2, {
    ...display(14, ready ? VOID : DIM),
    letterSpacing: 6,
    anchorX: 0.5,
    alpha: ready ? 1 : 0.6,
  });
  if (ready) touch.add('play', play, STAR, frame.actions.play);
  const small = labelSize > 9 ? labelSize : 8;
  drawButton(draw, 'practice', 'PRACTICE', { x: left + playW + gap, y, w: practiceW, h }, small, {
    action: frame.focusedChart !== undefined ? frame.actions.practice : undefined,
  });
  const autoX = left + playW + practiceW + gap * 2;
  drawButton(draw, 'auto', 'AUTO', { x: autoX, y, w: left + width - autoX, h }, small, {
    action: ready ? frame.actions.autoPlay : undefined,
  });
}

/** A secondary button: a solid plate with its label. Without an action it is faint and takes no click. */
function drawButton(
  { shapes, root, touch }: SelectDraw,
  id: string,
  label: string,
  rect: { x: number; y: number; w: number; h: number },
  size: number,
  { action, margin = 0 }: { action: (() => void) | undefined; margin?: number },
): void {
  const { x, y, w, h } = rect;
  const ready = action !== undefined;
  shapes.rect(x, y, w, h).fill({ color: AZURE, alpha: ready ? 0.16 : 0.05 });
  addText(root, label, x + w / 2 + 0.75, y + h / 2, {
    size,
    fill: ready ? STAR : DIM,
    fontFamily: DISPLAY_FONT,
    letterSpacing: 1.5,
    anchorX: 0.5,
    maxWidth: w - 8,
    alpha: ready ? 1 : 0.5,
  });
  if (action !== undefined) touch.add(id, rect, AZURE, action, { margin });
}
