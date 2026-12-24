import type { LibraryEntry } from '@be-music/player-skin-sdk';
import { type Container, Graphics } from 'pixi.js';
import type { PixiSelectFrame } from './types.ts';

/** The marks and icons that tell a select list's bars apart, shared by the built-in Pixi skins. */

/** A short tag before a bar's title. */
export interface SelectEntryMark {
  readonly label: string;
  readonly color: number;
  /** Its width at a type size of 8 px. */
  readonly width: number;
}

const COURSE_MARKS: Readonly<Record<string, SelectEntryMark>> = {
  expert: { label: 'EXPERT', color: 0x83dff0, width: 52 },
  nonstop: { label: 'NON STOP', color: 0xffbc80, width: 65 },
  grade: { label: 'DAN', color: 0xe2b4fa, width: 39 },
};

/**
 * Whether a chart that is not a file at hand can be played, in words as well as colour (the select list spec, §8.1): one
 * of the library's read online, a Registry chart tried, a difficulty table's chart to pick a release for, one being
 * looked up, one found nowhere, one out of reach, and one this player does not support.
 */
const AVAILABILITY_MARKS: Readonly<Record<string, SelectEntryMark>> = {
  online: { label: 'ONLINE', color: 0x83dff0, width: 50 },
  trial: { label: 'TRIAL', color: 0x9be2cb, width: 46 },
  candidates: { label: 'PICK', color: 0xffbc80, width: 40 },
  looking: { label: 'LOOKING', color: 0xb9c3d6, width: 58 },
  unresolved: { label: 'NOT FOUND', color: 0xff9b9b, width: 71 },
  unavailable: { label: 'UNAVAILABLE', color: 0xff9b9b, width: 84 },
  unsupported: { label: 'NOT SUPPORTED', color: 0xff9b9b, width: 97 },
};

/** The mark of a course, a difficulty table, or a chart that is not a file at hand. */
export function selectEntryMark(entry: LibraryEntry): SelectEntryMark | undefined {
  if (entry.kind === 'course') return COURSE_MARKS[entry.course.definition.kind];
  if (entry.kind === 'folder') {
    return entry.folder.kind === 'difficulty-table'
      ? { label: 'DIFFICULTY TABLE', color: 0x9be2cb, width: 104 }
      : undefined;
  }
  return entry.chart.availability !== undefined ? AVAILABILITY_MARKS[entry.chart.availability] : undefined;
}

const strokeOf = (color: number) => ({ color, width: 1.3, cap: 'round', join: 'round' }) as const;

/** Draws the icons of folders and courses, and keeps the ring of one being read turning. */
export class SelectEntryIcons {
  private readonly loaders: Graphics[] = [];
  private readonly style: ReturnType<typeof strokeOf>;

  constructor(color: number) {
    this.style = strokeOf(color);
  }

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
      const loader = new Graphics()
        .moveTo(6, 0)
        .arc(0, 0, 6, 0, Math.PI * 1.6)
        .stroke(this.style);
      loader.position.set(x, y);
      loader.alpha = row.alpha;
      layer.addChild(loader);
      this.loaders.push(loader);
      return;
    }
    drawStaticIcon(row, entry, x, y, this.style);
  }
}

function drawStaticIcon(
  row: Graphics,
  entry: Exclude<LibraryEntry, { kind: 'chart' }>,
  x: number,
  y: number,
  style: ReturnType<typeof strokeOf>,
): void {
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

/** The arrow at the end of a bar that opens. */
export function drawSelectEntryArrow(row: Graphics, x: number, y: number, color: number): void {
  row
    .moveTo(x - 2, y - 4)
    .lineTo(x + 2, y)
    .lineTo(x - 2, y + 4)
    .stroke({ color, alpha: 0.8, width: 1.3, cap: 'round', join: 'round' });
}
