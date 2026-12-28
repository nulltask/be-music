// The pictures of a number's digits. beatoraja cuts the source into `divx` by `divy` cells, counts them row by row and
// tells the layout from their count alone (`JsonSkinObjectLoader`), so a frame may run over several rows, or share one.

export interface BeatorajaDigitSheet {
  /** The cells of a frame: 0 to 9, then the others of its layout, then those of a negative number if it has any. */
  readonly size: number;
  /** How many whole frames the cells make. Without one the number never shows. */
  readonly frames: number;
  /** The first cell of a negative number, in a layout that has its own. */
  readonly negative?: number;
}

interface DigitGrid {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly divx: number;
  readonly divy: number;
}

export function beatorajaDigitCellCount({ divx, divy }: Pick<DigitGrid, 'divx' | 'divy'>): number {
  return Math.max(1, Math.trunc(divx)) * Math.max(1, Math.trunc(divy));
}

/** Cell `cell` of frame `frame`, as a rect of the source. */
export function beatorajaDigitCellRect(
  grid: DigitGrid,
  sheet: BeatorajaDigitSheet,
  frame: number,
  cell: number,
): { x: number; y: number; w: number; h: number } {
  const divx = Math.max(1, Math.trunc(grid.divx));
  const w = Math.floor(grid.w / divx);
  const h = Math.floor(grid.h / Math.max(1, Math.trunc(grid.divy)));
  const at = clampFrame(sheet, frame) * sheet.size + cell;
  return { x: grid.x + (at % divx) * w, y: grid.y + Math.floor(at / divx) * h, w, h };
}

/**
 * The frame shown `elapsedMs` into the animation (`SkinSourceImageSet.getImageIndex`): `cycle` ms take it through all of
 * them once. The first one without a cycle, and before the animation starts.
 */
export function beatorajaDigitFrameAt(sheet: BeatorajaDigitSheet, cycle: number, elapsedMs: number): number {
  if (cycle <= 0 || sheet.frames <= 1 || !Number.isFinite(elapsedMs) || elapsedMs < 0) return 0;
  return clampFrame(sheet, Math.floor(((Math.floor(elapsedMs) % cycle) * sheet.frames) / cycle));
}

function clampFrame(sheet: BeatorajaDigitSheet, frame: number): number {
  return Number.isFinite(frame) ? Math.max(0, Math.min(sheet.frames - 1, Math.trunc(frame))) : 0;
}

/** How many slots of a composed number draw nothing: what `align` shifts it by (`shiftbase` in `SkinNumber`). */
export function countHiddenCells(cells: ReadonlyArray<{ readonly hidden: boolean }>): number {
  let count = 0;
  for (let index = 0; index < cells.length; index += 1) if (cells[index]!.hidden) count += 1;
  return count;
}
