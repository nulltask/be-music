import type { Container, Graphics } from 'pixi.js';
import {
  CLEAR_LAMP_COLORS,
  browseEntryCount,
  folderLampRows,
  type BeMusicFolderLamps,
  type BeMusicSelectFrame,
} from '@be-music/player-skin-sdk';
import type { SkinTextOptions } from '../pixi-kit/index.ts';
import { drawReticle } from './draw.ts';
import { SYN_DIM, SYN_DISPLAY_FONT, SYN_MIST, SYN_VOID, SYN_WHITE } from './style.ts';

/** The folder under the cursor as the info card shows it: its name, its size, and the player's lamps in it. */
export interface FocusedFolder {
  title: string;
  detail: string;
  lamps: BeMusicFolderLamps | undefined;
}

/** The focused folder, or `undefined` on a chart or a course, and on a bar that only says something. */
export function focusedFolder(
  frame: Pick<BeMusicSelectFrame, 'entries' | 'selectedIndex' | 'lang' | 'folderLamps'>,
): FocusedFolder | undefined {
  const entry = frame.entries[frame.selectedIndex];
  if (entry?.kind !== 'folder' || entry.folder.kind === 'loading' || entry.folder.kind === 'section') return undefined;
  return {
    title: entry.folder.label,
    detail: browseEntryCount(entry, frame.lang) ?? '',
    lamps: frame.folderLamps?.(entry.folder),
  };
}

/** The panel's height: the space a chart's facts take on the info card. */
export const FOLDER_LAMP_PANEL_H = 138;

/**
 * The player's lamps in the focused folder, where a chart's facts sit on the info card: a bar split by lamp, then each
 * lamp's name and count in two columns. The charts that cannot be played end the bar, dark, and have a row of their own.
 */
export function drawFolderLampPanel(
  chrome: Graphics,
  addText: (text: string, x: number, y: number, options?: SkinTextOptions) => Container,
  lamps: BeMusicFolderLamps,
  options: { x: number; y: number; w: number; accent: number; size: number },
): void {
  const { x, y, w, accent, size } = options;
  chrome.rect(x, y, w, FOLDER_LAMP_PANEL_H).fill({ color: SYN_VOID, alpha: 0.5 });
  chrome.rect(x, y, w, FOLDER_LAMP_PANEL_H).stroke({ color: accent, width: 1, alpha: 0.25 });
  drawReticle(chrome, x, y, w, FOLDER_LAMP_PANEL_H, SYN_MIST, 0.6, { arm: 5, width: 1 });
  const rows = folderLampRows(lamps);
  const barW = w - 20;
  let barX = x + 10;
  // Best lamp first, so the bar fills from the left as a folder is cleared.
  for (const { lamp, count } of [...rows].reverse()) {
    const part = (barW * count) / lamps.total;
    if (lamp !== undefined && part > 0) {
      chrome.rect(barX, y + 10, part, 8).fill({ color: CLEAR_LAMP_COLORS[lamp], alpha: 0.9 });
    }
    if (lamp !== undefined) barX += part;
  }
  chrome.rect(x + 10, y + 10, barW, 8).stroke({ color: SYN_MIST, width: 1, alpha: 0.3 });
  const columnW = (barW - 14) / 2;
  const perColumn = Math.ceil(rows.length / 2);
  rows.forEach(({ lamp, label, count }, index) => {
    const left = x + 10 + (index < perColumn ? 0 : columnW + 14);
    const rowY = y + 34 + (index % perColumn) * 17;
    const font = { size, fontFamily: SYN_DISPLAY_FONT, anchorY: 0.5 } as const;
    if (lamp !== undefined) chrome.rect(left, rowY - 4, 3, 8).fill({ color: CLEAR_LAMP_COLORS[lamp], alpha: 1 });
    addText(label, left + 8, rowY, { ...font, fill: count > 0 ? SYN_MIST : SYN_DIM, maxWidth: columnW - 44 });
    addText(String(count), left + columnW, rowY, { ...font, fill: count > 0 ? SYN_WHITE : SYN_DIM, anchorX: 1 });
  });
}
