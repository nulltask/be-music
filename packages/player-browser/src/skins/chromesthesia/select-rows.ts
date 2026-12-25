import {
  CLEAR_LAMP_COLORS,
  browseEntryBadge,
  browseEntryCount,
  browseEntryTitle,
  describeBestRecord,
  resolveChartRowFacts,
  type ChartRowFacts,
  type LibraryChart,
  type LibraryEntry,
} from '@be-music/player-skin-sdk';
import { Container, Graphics } from 'pixi.js';
import { type PixiSelectFrame, type SkinTextOptions } from '../pixi-kit/index.ts';
import { drawSelectEntryArrow, selectEntryMark, type SelectEntryIcons } from './select-entry-icons.ts';
import { entryBestRecord, isFaintEntry } from './select-model.ts';
import { spectrumHex } from './color.ts';
import type { ClearLamps } from './lamps.ts';
import { FACT_COLUMNS, type SelectPlan } from './select-layout.ts';
import { DIM, GOLD, MIST, STAR } from './style.ts';
import { addText, display } from './text.ts';

/** How faint a bar that cannot be played or opened is. */
const FAINT_ALPHA = 0.45;
/** Where a bar's level or icon is centred, and where its title starts. */
const BADGE_X = 23;
const TITLE_X = 45;
/** The widest a folder's or a course's count, and what a folder says of a chart, may run. */
const COUNT_MAX_W = 150;
/** Each lamp's flicker runs a little behind the one above, so a list of them ripples. */
const LAMP_RIPPLE = 0.07;
/** The slab every bar is. */
const SLAB = 0x071321;
const SLAB_ALPHA = 0.72;

export interface RowDraw {
  readonly frame: PixiSelectFrame;
  readonly plan: SelectPlan;
  readonly icons: SelectEntryIcons;
  readonly lamps: ClearLamps;
}

/**
 * One bar of the list, drawn from its own top left corner, so it can be moved as one: a solid slab with the clear lamp
 * along its edge, the level on a block of its colour, the title, and the facts in columns.
 */
export function drawSelectRow(draw: RowDraw, entry: LibraryEntry, entryIndex: number, alpha: number): Container {
  const { frame, plan } = draw;
  const { barH: h, listW: w, portrait } = plan;
  const active = entryIndex === frame.selectedIndex;
  const row = new Container();
  row.label = `chromesthesia-select/row[idx=${entryIndex},kind=${entry.kind}${active ? ',active' : ''}]`;
  row.alpha = isFaintEntry(entry) ? alpha * FAINT_ALPHA : alpha;
  const shapes = new Graphics();
  row.addChild(shapes);
  shapes.rect(0, 0, w, h).fill({ color: SLAB, alpha: SLAB_ALPHA });
  const middle = h / 2;
  if (entry.kind === 'chart') {
    drawLevel(shapes, row, entry, h, portrait);
    drawRivalLamp(shapes, frame, entry.chart, h);
  } else {
    draw.icons.draw(row, shapes, entry, BADGE_X, middle);
    if (entry.kind === 'folder' && entry.folder.disabled !== true) {
      drawSelectEntryArrow(shapes, w - 13, middle, STAR);
    }
  }
  const record = entryBestRecord(frame, entry);
  draw.lamps.add(row, record?.lamp, 0, 0, h, entryIndex * LAMP_RIPPLE);
  if (portrait) drawTallBar(draw, row, shapes, entry, active);
  else drawBar(draw, row, shapes, entry, active);
  return row;
}

/** The level on a block of its own light: aqua for the easiest through violet to coral for the hardest. */
function drawLevel(shapes: Graphics, row: Container, entry: LibraryEntry, h: number, portrait: boolean): void {
  const level = browseEntryBadge(entry);
  const color = levelLight(Number.parseFloat(level));
  shapes.rect(10, 0, 26, h).fill({ color, alpha: 0.24 });
  addText(row, level, BADGE_X, h / 2, {
    ...display(portrait ? 10 : level.length > 2 ? 7 : 9),
    anchorX: 0.5,
    maxWidth: 22,
  });
}

/** The light of level `level`, out of the usual twelve. */
export function levelLight(level: number): number {
  const share = Number.isFinite(level) ? Math.max(0, Math.min(1, level / 12)) : 0;
  return spectrumHex(0.95 - 0.92 * share, 0.3);
}

/** The rival's lamp beside the player's own: slimmer, shorter and steady, so the two are told apart. */
function drawRivalLamp(shapes: Graphics, frame: PixiSelectFrame, chart: LibraryChart, h: number): void {
  const lamp = frame.chartScoreboard?.(chart)?.rival?.lamp;
  if (lamp === undefined || lamp === 'NO_PLAY') return;
  shapes.rect(5, 6, 2, h - 12).fill({ color: CLEAR_LAMP_COLORS[lamp] });
}

/** Draws a bar's mark at `x` and returns where what follows it starts. */
function drawMark(row: Container, shapes: Graphics, entry: LibraryEntry, x: number, middle: number): number {
  const mark = selectEntryMark(entry);
  if (!mark) return x;
  shapes.rect(x, middle - 7, mark.width, 14).fill({ color: mark.color, alpha: 0.18 });
  addText(row, mark.label, x + mark.width / 2, middle, {
    ...display(8, mark.color),
    letterSpacing: 0.6,
    anchorX: 0.5,
  });
  return x + mark.width + 8;
}

const tempoText = ({ bpm }: ChartRowFacts): string => (bpm === '—' ? bpm : `${bpm} BPM`);

/** The landscape bar: one line, with the facts a player checks before picking in fixed columns on the right. */
function drawBar(
  { frame, plan }: RowDraw,
  row: Container,
  shapes: Graphics,
  entry: LibraryEntry,
  active: boolean,
): void {
  const middle = plan.barH / 2;
  const chart = entry.kind === 'chart' ? entry.chart : undefined;
  const right = plan.listW - (entry.kind === 'folder' ? 27 : 12);
  const ink = active ? STAR : MIST;
  const figure = (fill: number, maxWidth?: number): SkinTextOptions => ({
    ...display(9, fill),
    letterSpacing: 1,
    anchorX: 1,
    marquee: active,
    ...(maxWidth !== undefined ? { maxWidth } : {}),
  });
  let free = right;
  if (chart) {
    const facts = resolveChartRowFacts(chart);
    addText(row, tempoText(facts), free, middle, figure(active ? STAR : DIM, FACT_COLUMNS.bpm));
    free -= FACT_COLUMNS.bpm + 12;
    addText(row, facts.length, free, middle, figure(ink, FACT_COLUMNS.length));
    free -= FACT_COLUMNS.length + 12;
    addText(row, 'NOTES', free, middle, { ...figure(DIM), size: 7 });
    addText(row, facts.notes, free - 46, middle, figure(ink, FACT_COLUMNS.notes - 48));
    free -= FACT_COLUMNS.notes + 8;
    const rank = describeBestRecord(entryBestRecord(frame, entry), chart.totalNotes)?.rank;
    if (rank !== undefined) {
      addText(row, rank, free, middle, figure(rank === 'AAA' ? GOLD : ink, FACT_COLUMNS.rank));
    }
    free -= FACT_COLUMNS.rank + 8;
    for (const tag of [...facts.tags].reverse()) {
      const tagW = 10 + tag.length * 6.5;
      free -= tagW;
      shapes.rect(free, middle - 6, tagW, 12).fill({ color: active ? STAR : MIST, alpha: active ? 0.24 : 0.12 });
      addText(row, tag, free + tagW / 2, middle, {
        ...display(7, ink),
        letterSpacing: 0.5,
        anchorX: 0.5,
        maxWidth: tagW - 4,
      });
      free -= 4;
    }
    free -= 7;
  } else {
    const count = browseEntryCount(entry, frame.lang);
    if (count) free -= Math.min(COUNT_MAX_W, addText(row, count, free, middle, figure(ink, COUNT_MAX_W)).width) + 12;
  }
  // What the folder says of the chart stands whole before the facts, whatever the title's length.
  if (entry.kind === 'chart' && entry.note !== undefined) {
    const note = addText(row, entry.note, free - 4, middle, {
      size: 10,
      weight: '500',
      fill: GOLD,
      anchorX: 1,
      maxWidth: COUNT_MAX_W,
    });
    free -= Math.min(COUNT_MAX_W, note.width) + 16;
  }
  const left = drawMark(row, shapes, entry, TITLE_X, middle);
  const title = addTitle(row, entry, left, middle, 11, Math.max(24, free - left), active);
  // The artist follows while there is room.
  const artist = chart?.artist?.trim();
  const artistX = left + title.width + 10;
  if (artist && free - artistX >= 40) {
    addText(row, artist, artistX, middle, {
      size: 9,
      weight: '300',
      fill: active ? MIST : DIM,
      maxWidth: free - artistX,
      marquee: active,
    });
  }
}

/** The bar on a phone: two lines, the title over the artist and the tempo over the notes. */
function drawTallBar(
  { frame, plan }: RowDraw,
  row: Container,
  shapes: Graphics,
  entry: LibraryEntry,
  active: boolean,
): void {
  const middle = plan.barH / 2;
  const upper = middle - 7;
  const lower = middle + 8;
  const chart = entry.kind === 'chart' ? entry.chart : undefined;
  const right = plan.listW - (entry.kind === 'folder' ? 26 : 10);
  const figure = (fill: number, maxWidth: number): SkinTextOptions => ({
    ...display(10, fill),
    letterSpacing: 0.5,
    anchorX: 1,
    maxWidth,
    marquee: active,
  });
  let factsW = 0;
  if (chart) {
    const facts = resolveChartRowFacts(chart);
    // A catalog row tells its length as well.
    const timed = chart.catalogStats !== undefined;
    factsW = timed ? 104 : 84;
    addText(row, tempoText(facts), right, upper, figure(active ? STAR : MIST, factsW));
    const notes = facts.notes === '—' ? facts.notes : `${facts.notes} NOTES`;
    addText(row, timed ? `${notes}  ${facts.length}` : notes, right, lower, figure(DIM, factsW));
  } else {
    const count = browseEntryCount(entry, frame.lang);
    if (count) factsW = Math.min(COUNT_MAX_W, addText(row, count, right, middle, figure(MIST, COUNT_MAX_W)).width);
  }
  const left = drawMark(row, shapes, entry, TITLE_X, middle);
  const room = Math.max(24, right - factsW - 10 - left);
  // What the folder says of the chart takes the artist's line: the card names the artist.
  const note = entry.kind === 'chart' ? entry.note : undefined;
  const second = note ?? chart?.artist?.trim();
  addTitle(row, entry, left, second ? upper : middle, 12, room, active);
  if (second) {
    addText(row, second, left, lower, {
      size: 10,
      weight: note === undefined ? '300' : '500',
      fill: note !== undefined ? GOLD : active ? MIST : DIM,
      maxWidth: room,
      marquee: active,
    });
  }
}

function addTitle(
  row: Container,
  entry: LibraryEntry,
  x: number,
  y: number,
  size: number,
  maxWidth: number,
  active: boolean,
): Container {
  return addText(row, browseEntryTitle(entry), x, y, {
    size,
    weight: active ? '500' : '300',
    maxWidth,
    // Only the bar under the cursor scrolls a long title; the others show its start.
    marquee: active,
  });
}
