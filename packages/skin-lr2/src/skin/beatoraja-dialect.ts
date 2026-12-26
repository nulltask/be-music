/**
 * What the LR2 CSV commands mean on a skin written for beatoraja (`LR2Skin.dialect`): the columns beatoraja adds, and
 * the ones it reads differently from LR2. Source: `LR2SkinCSVLoader` and `LR2PlaySkinLoader`.
 */

import { toNumber } from './fields.ts';
import type { LR2BeatorajaDigits, LR2BeatorajaGauge, LR2DestinationRect, LR2NumberAlignment } from './types.ts';
import type { SourceRect } from './parse-context.ts';

/** The columns beatoraja adds after a number's digits: `zeropadding` (`undefined` where it is blank) and `space`. */
export interface BeatorajaDigitColumns {
  zeroPadding: number | undefined;
  space: number;
}

export function parseBeatorajaDigitColumns(row: readonly string[]): BeatorajaDigitColumns {
  const zeroPadding = row[14]?.trim() ?? '';
  return {
    zeroPadding: zeroPadding === '' ? undefined : Math.trunc(toNumber(zeroPadding, 0)),
    space: Math.trunc(toNumber(row[15], 0)),
  };
}

/** Which command a digit sheet belongs to: beatoraja cuts and pads the three differently. */
export type BeatorajaDigitUse = 'number' | 'combo' | 'bar-level';

/**
 * How beatoraja lays out a digit sheet of `divx × divy` cells, or `undefined` for one it draws nothing from (fewer than
 * ten cells). A combo's sets are the sheet's rows. Any other sheet has sets of 24, 10 or 11 cells, tried in that order.
 */
export function resolveBeatorajaDigits(
  use: BeatorajaDigitUse,
  sheet: Pick<SourceRect, 'divx' | 'divy'>,
  padding: number,
  columns: BeatorajaDigitColumns,
): LR2BeatorajaDigits | undefined {
  const { space } = columns;
  if (use === 'combo') {
    if (sheet.divx < 10) return undefined;
    return { setSize: sheet.divx, signed: false, places: padding, zeroPadding: sheet.divy > 10 ? 2 : 0, space };
  }
  const cells = sheet.divx * sheet.divy;
  if (cells < 10) return undefined;
  if (cells % 24 === 0) {
    // The sign takes a place of its own.
    const zeroPadding = use === 'number' ? (columns.zeroPadding ?? 2) : 0;
    return { setSize: 24, signed: true, places: padding + 1, zeroPadding, space };
  }
  const setSize = cells % 10 === 0 ? 10 : 11;
  return { setSize, signed: false, places: padding, zeroPadding: setSize === 11 ? 2 : 0, space };
}

/** beatoraja centres a combo a skin aligns left, as LR2 centres every combo. */
export function resolveBeatorajaComboAlignment(alignment: LR2NumberAlignment): LR2NumberAlignment {
  return alignment === 'left' ? 'center' : alignment;
}

/** One `#SRC_GROOVEGAUGE(_EX)` with the `#DST_GROOVEGAUGE` rows after it. beatoraja draws each pair as a gauge. */
export interface BeatorajaGaugeEntry {
  source: SourceRect;
  /** 0 = 1P side, 1 = 2P side. */
  index: number;
  addX: number;
  addY: number;
  /** The `_EX` form, whose sheet has cells of their own for the EX-HARD and HAZARD gauges. */
  ex: boolean;
  parts: number;
  type: number;
  range: number;
  cycleMs: number;
  riseStartMs: number;
  riseEndMs: number;
  destinations: LR2DestinationRect[];
}

/** `#SRC_GROOVEGAUGE,index,gr,x,y,w,h,divx,divy,cycle,timer,addx,addy,parts,type,range,cycle,start,end` */
export function parseBeatorajaGauge(row: readonly string[], source: SourceRect, ex: boolean): BeatorajaGaugeEntry {
  return {
    source,
    index: Math.trunc(toNumber(row[1], 0)) === 1 ? 1 : 0,
    addX: toNumber(row[11], 0),
    addY: toNumber(row[12], 0),
    ex,
    parts: Math.trunc(toNumber(row[13], 0)),
    type: Math.trunc(toNumber(row[14], 0)),
    range: Math.trunc(toNumber(row[15], 0)),
    cycleMs: Math.trunc(toNumber(row[16], 0)),
    riseStartMs: Math.trunc(toNumber(row[17], 0)),
    riseEndMs: Math.trunc(toNumber(row[18], 0)),
    destinations: [],
  };
}

const GAUGE_KINDS = 6;
const NODES_PER_GAUGE_KIND = 6;
/** The first of beatoraja's gauge kinds that an `_EX` sheet has its own cells for: EX-HARD, then HAZARD. */
const FIRST_EX_GAUGE_KIND = 4;

/**
 * Cuts a gauge's sheet as beatoraja does, or `undefined` for a sheet of less than one frame. The six nodes of a gauge
 * kind are the lit, unlit and last lit part, each above and below the clear border. A sheet for the flickering
 * animation may have cells of its own for the last lit part (six to a frame, or twelve in the `_EX` form); otherwise it
 * looks like any lit one. A gauge without a `parts` column has 50 parts, or 24 on a 9-key skin.
 */
export function resolveBeatorajaGauge(
  entry: Omit<BeatorajaGaugeEntry, 'destinations'>,
  nineKeys: boolean,
): LR2BeatorajaGauge | undefined {
  const cells = entry.source.divx * entry.source.divy;
  const flickering = entry.type === 3 && cells % (entry.ex ? 12 : 6) === 0;
  const frameCells = (entry.ex ? 8 : 4) + (flickering ? (entry.ex ? 4 : 2) : 0);
  if (cells < frameCells) return undefined;
  const nodes: number[] = [];
  for (let kind = 0; kind < GAUGE_KINDS; kind += 1) {
    const exKind = entry.ex && kind >= FIRST_EX_GAUGE_KIND;
    for (let node = 0; node < NODES_PER_GAUGE_KIND; node += 1) {
      const last = node >= 4;
      if (last && flickering) nodes.push((entry.ex ? 8 : 4) + (node - 4) + (exKind ? 2 : 0));
      else nodes.push((last ? node - 4 : node) + (exKind ? 4 : 0));
    }
  }
  const animation =
    entry.parts === 0
      ? { parts: nineKeys ? 24 : 50, type: 0, range: nineKeys ? 0 : 3, cycleMs: 33 }
      : { parts: entry.parts, type: entry.type, range: entry.range, cycleMs: entry.cycleMs };
  return { frameCells, nodes, ...animation, riseStartMs: entry.riseStartMs, riseEndMs: entry.riseEndMs };
}
