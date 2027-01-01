import { type PixiSelectFrame, SkinGraphics } from '../pixi-kit/index.ts';
import {
  CHART_AVAILABILITY_LABELS,
  COURSE_KIND_LABELS,
  type ChartAvailability,
  type LibraryEntry,
} from '@be-music/player-skin-sdk';
import { type Container, type Graphics } from 'pixi.js';
import { addSynesthesiaText } from './figures.ts';
import { SYN_DISPLAY_FONT, SYN_MIST, SYN_WHITE } from './style.ts';

/** The mark of each kind of course; the SDK names it. */
const COURSE_MARKS = {
  expert: { color: 0x83dff0, width: 52 },
  nonstop: { color: 0xffbc80, width: 60 },
  grade: { color: 0xe2b4fa, width: 39 },
};

/**
 * The mark that says whether a chart that is not a file at hand can be played, in words (the SDK's) as well as colour
 * (the select list spec, §8.1).
 */
const AVAILABILITY_MARKS: Readonly<Record<ChartAvailability, { color: number; width: number }>> = {
  online: { color: 0x83dff0, width: 50 },
  trial: { color: 0x83dff0, width: 50 },
  candidates: { color: 0xffbc80, width: 40 },
  looking: { color: 0xb9c3d6, width: 58 },
  unresolved: { color: 0xff9b9b, width: 71 },
  unavailable: { color: 0xff9b9b, width: 84 },
  unsupported: { color: 0xff9b9b, width: 97 },
};

const style = { color: SYN_MIST, width: 1.3, cap: 'round', join: 'round' } as const;

export class SelectEntryIcons {
  private readonly loaders: Graphics[] = [];

  reset(): void {
    this.loaders.length = 0;
  }

  tick(nowMs: number, effects: PixiSelectFrame['effects']): void {
    if (!this.loaders.length) return;
    const period = effects === 'reduced' ? 2000 : 1000;
    const angle = effects === 'off' ? 0 : ((nowMs % period) / period) * Math.PI * 2;
    for (const loader of this.loaders) loader.rotation = angle;
  }

  draw(layer: Container, row: Graphics, entry: Exclude<LibraryEntry, { kind: 'chart' }>, x: number, y: number): void {
    if (entry.kind === 'folder' && entry.folder.kind === 'loading') {
      // Only the ring turns. Keep its origin at the center so the row and its label stay still.
      const loader = new SkinGraphics()
        .moveTo(6, 0)
        .arc(0, 0, 6, 0, Math.PI * 1.6)
        .stroke(style);
      loader.position.set(x, y);
      loader.alpha = row.alpha;
      layer.addChild(loader);
      this.loaders.push(loader);
      return;
    }
    drawStaticIcon(row, entry, x, y);
  }
}

function drawStaticIcon(row: Graphics, entry: Exclude<LibraryEntry, { kind: 'chart' }>, x: number, y: number): void {
  if (entry.kind === 'course') {
    row
      .moveTo(x - 4, y + 6)
      .lineTo(x - 4, y - 5)
      .lineTo(x + 5, y - 5)
      .lineTo(x + 2, y - 2)
      .lineTo(x + 5, y + 1)
      .lineTo(x - 4, y + 1)
      .stroke(style);
  } else if (entry.folder.kind === 'bemuse-server') {
    row
      .moveTo(x - 4, y + 4)
      .bezierCurveTo(x - 10, y + 4, x - 9, y - 3, x - 4, y - 3)
      .bezierCurveTo(x - 2, y - 9, x + 5, y - 7, x + 5, y - 3)
      .bezierCurveTo(x + 11, y - 3, x + 10, y + 4, x + 5, y + 4)
      .closePath()
      .stroke(style);
  } else if (entry.folder.kind === 'artist') {
    // One person, as the Registry draws an Artist (Lucide's user-round).
    row.circle(x, y - 2.5, 2.8).stroke(style);
    // An arc goes on from the path's last point: move to its start first, or a line joins it to that point.
    row
      .moveTo(x - 5, y + 6)
      .arc(x, y + 6, 5, Math.PI, Math.PI * 2)
      .stroke(style);
  } else if (entry.folder.kind === 'team') {
    // Two people, as the Registry draws a Team (Lucide's users-round): one in front, one behind on the right.
    row.circle(x - 2, y - 2.5, 2.6).stroke(style);
    row
      .moveTo(x - 6.6, y + 6)
      .arc(x - 2, y + 6, 4.6, Math.PI, Math.PI * 2)
      .stroke(style);
    row
      .moveTo(x + 3, y - 6.1)
      .arc(x + 3, y - 3.5, 2.6, -Math.PI / 2, Math.PI / 2)
      .stroke(style);
    row
      .moveTo(x + 4.5, y + 1)
      .quadraticCurveTo(x + 7, y + 2.5, x + 7, y + 6)
      .stroke(style);
  } else if (entry.folder.kind === 'package') {
    // A box, as the Registry draws a Package (Lucide's package): its outline, the seams of its lid, and a strap.
    row.poly([x, y - 6.5, x + 6, y - 3.5, x + 6, y + 3.5, x, y + 6.5, x - 6, y + 3.5, x - 6, y - 3.5]).stroke(style);
    row
      .moveTo(x - 6, y - 3.5)
      .lineTo(x, y - 0.5)
      .lineTo(x + 6, y - 3.5)
      .stroke(style);
    row
      .moveTo(x, y - 0.5)
      .lineTo(x, y + 6.5)
      .stroke(style);
    row
      .moveTo(x - 3, y - 5)
      .lineTo(x + 3, y - 2)
      .stroke(style);
  } else if (entry.folder.kind === 'section') {
    // A heading of the search results: a rule.
    row
      .moveTo(x - 6, y)
      .lineTo(x + 6, y)
      .stroke(style);
  } else if (entry.folder.kind === 'difficulty-table') {
    row.roundRect(x - 6, y - 5, 12, 10, 1).stroke(style);
    row
      .moveTo(x - 6, y - 1)
      .lineTo(x + 6, y - 1)
      .stroke(style);
    row
      .moveTo(x - 1, y - 1)
      .lineTo(x - 1, y + 5)
      .stroke(style);
  } else {
    row.poly([x - 7, y + 5, x - 7, y - 5, x - 2, y - 5, x, y - 3, x + 7, y - 3, x + 7, y + 5]).stroke(style);
  }
}

/** The mark before a row's title: a course's kind, a difficulty table, or a chart that is not a file at hand. */
function entryMark(entry: LibraryEntry): { label: string; color: number; width: number } | undefined {
  if (entry.kind === 'course') {
    const { kind } = entry.course.definition;
    return { label: COURSE_KIND_LABELS[kind], ...COURSE_MARKS[kind] };
  }
  if (entry.kind === 'folder') {
    return entry.folder.kind === 'difficulty-table'
      ? { label: 'DIFFICULTY TABLE', color: 0x9be2cb, width: 104 }
      : undefined;
  }
  const { availability } = entry.chart;
  return availability && { label: CHART_AVAILABILITY_LABELS[availability], ...AVAILABILITY_MARKS[availability] };
}

export function drawSelectEntryMark(
  row: Graphics,
  layer: Container,
  entry: LibraryEntry,
  x: number,
  y: number,
  alpha: number,
): number {
  const mark = entryMark(entry);
  if (!mark) return x;
  row.roundRect(x, y - 7, mark.width, 14, 4).fill({ color: mark.color, alpha: 0.15 });
  addSynesthesiaText(layer, mark.label, x + mark.width / 2, y, {
    size: 8,
    fill: mark.color,
    fontFamily: SYN_DISPLAY_FONT,
    letterSpacing: 0.6,
    anchorX: 0.5,
    anchorY: 0.5,
    alpha,
  });
  return x + mark.width + 8;
}

export function drawSelectEntryArrow(row: Graphics, x: number, y: number): void {
  row
    .moveTo(x - 2, y - 4)
    .lineTo(x + 2, y)
    .lineTo(x - 2, y + 4)
    .stroke({ color: SYN_WHITE, alpha: 0.8, width: 1.3, cap: 'round', join: 'round' });
}
