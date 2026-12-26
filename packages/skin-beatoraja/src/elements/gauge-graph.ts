// Strict-typed normalization for beatoraja `gaugegraph[]` declarations (`JsonSkin.GaugeGraph`).
//
// `gaugegraph` draws the gauge over the play on the result screen (`SkinGaugeGraphObject`): a backdrop in two colours,
// parted at the clear border, and the gauge as a line that changes its colour there. The colours go by the gauge the
// play ran on. The renderer reads the gauge from a host callback (`resolveGaugeGraph()`), and hides the graph without it.

import { flattenBeatorajaElements, type NormalizedElement } from './base.ts';
import { gaugeGraphColor, type BeatorajaGraphColor } from './color.ts';
import type { BeatorajaImageId } from './image.ts';

export interface BeatorajaGaugeGraphElement {
  /** Destination id this gaugegraph targets. Same id space as `image[]` / `graph[]` / `text[]`. */
  id: BeatorajaImageId;
  /**
   * The colours of `color[]` (`RRGGBB`, or `RRGGBBAA` for one that lets through what is under the graph): four for each
   * of the six kinds of gauge ({@link resolveBeatorajaGaugeGraphColors}), in the order of
   * {@link BeatorajaGaugeGraphColors}. With one or more of them, the fields below are not read.
   */
  colors: ReadonlyArray<string>;
  /** The colours by name, read without `color[]`; the defaults are `JsonSkin.GaugeGraph`'s. */
  assistClearBGColor: string;
  assistAndEasyFailBGColor: string;
  grooveFailBGColor: string;
  grooveClearAndHardBGColor: string;
  exHardBGColor: string;
  hazardBGColor: string;
  assistClearLineColor: string;
  assistAndEasyFailLineColor: string;
  grooveFailLineColor: string;
  grooveClearAndHardLineColor: string;
  exHardLineColor: string;
  hazardLineColor: string;
  borderlineColor: string;
  borderColor: string;
  /** `if` codes that gate visibility (AND-merged with the destination's `op[]`). */
  ifCodes: ReadonlyArray<number>;
}

export function normalizeBeatorajaGaugeGraphs(input: unknown): BeatorajaGaugeGraphElement[] {
  const flattened = flattenBeatorajaElements(input);
  const out: BeatorajaGaugeGraphElement[] = [];
  for (const entry of flattened) {
    const normalized = normalizeOne(entry);
    if (normalized !== undefined) out.push(normalized);
  }
  return out;
}

function normalizeOne(entry: NormalizedElement): BeatorajaGaugeGraphElement | undefined {
  const f = entry.fields;
  const id = f.id;
  if (typeof id !== 'string' && typeof id !== 'number') return undefined;
  return {
    id,
    colors: stringArray(f.color),
    assistClearBGColor: stringField(f.assistClearBGColor, '440044'),
    assistAndEasyFailBGColor: stringField(f.assistAndEasyFailBGColor, '004444'),
    grooveFailBGColor: stringField(f.grooveFailBGColor, '004400'),
    grooveClearAndHardBGColor: stringField(f.grooveClearAndHardBGColor, '440000'),
    exHardBGColor: stringField(f.exHardBGColor, '444400'),
    hazardBGColor: stringField(f.hazardBGColor, '444444'),
    assistClearLineColor: stringField(f.assistClearLineColor, 'ff00ff'),
    assistAndEasyFailLineColor: stringField(f.assistAndEasyFailLineColor, '00ffff'),
    grooveFailLineColor: stringField(f.grooveFailLineColor, '00ff00'),
    grooveClearAndHardLineColor: stringField(f.grooveClearAndHardLineColor, 'ff0000'),
    exHardLineColor: stringField(f.exHardLineColor, 'ffff00'),
    hazardLineColor: stringField(f.hazardLineColor, 'cccccc'),
    borderlineColor: stringField(f.borderlineColor, 'ff0000'),
    borderColor: stringField(f.borderColor, '440000'),
    ifCodes: entry.ifCodes,
  };
}

function stringField(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function stringArray(input: unknown): ReadonlyArray<string> {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const v of input) {
    if (typeof v === 'string' && v.length > 0) out.push(v);
  }
  return out;
}

/** The colours a gauge graph is drawn in for one kind of gauge. */
export interface BeatorajaGaugeGraphColors {
  /** The line at and above the clear border. */
  readonly borderLine: BeatorajaGraphColor;
  /** The backdrop from the clear border up, painted over `fill`. */
  readonly borderFill: BeatorajaGraphColor;
  /** The line below the border. */
  readonly line: BeatorajaGraphColor;
  /** The whole backdrop. */
  readonly fill: BeatorajaGraphColor;
}

/** Which of the six colour sets a gauge takes (`SkinGaugeGraphObject.typetable`): the class gauges share three. */
const GAUGE_COLOR_SETS = [0, 1, 2, 3, 4, 5, 3, 4, 5, 3] as const;

/** The colours `element` draws the gauge `mode` (`BEATORAJA_GAUGE_MODE`) in. */
export function resolveBeatorajaGaugeGraphColors(
  element: BeatorajaGaugeGraphElement,
  mode: number,
): BeatorajaGaugeGraphColors {
  const set = GAUGE_COLOR_SETS[mode] ?? 2;
  if (element.colors.length > 0) {
    const part = (index: number): BeatorajaGraphColor => gaugeGraphColor(element.colors[set * 4 + index]);
    return { borderLine: part(0), borderFill: part(1), line: part(2), fill: part(3) };
  }
  const named = [
    [element.assistClearLineColor, element.assistClearBGColor],
    [element.assistAndEasyFailLineColor, element.assistAndEasyFailBGColor],
    [element.grooveFailLineColor, element.grooveFailBGColor],
    [element.grooveClearAndHardLineColor, element.grooveClearAndHardBGColor],
    [element.exHardLineColor, element.exHardBGColor],
    [element.hazardLineColor, element.hazardBGColor],
  ] as const;
  const line = gaugeGraphColor(named[set][0]);
  const fill = gaugeGraphColor(named[set][1]);
  // The gauges without a border to reach have one colour each for the line and the backdrop.
  if (set >= 3) return { borderLine: line, borderFill: fill, line, fill };
  return {
    borderLine: gaugeGraphColor(element.borderlineColor),
    borderFill: gaugeGraphColor(element.borderColor),
    line,
    fill,
  };
}
