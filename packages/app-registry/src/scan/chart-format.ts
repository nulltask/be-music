/**
 * The chart formats the Registry reads. `bmc` and `bmd` are KaleidBeat's: BMS with its extension commands, and BMS
 * whose `#WAVxx` may define a synthesizer sound instead of naming a file, read with its object IDs in base 62.
 */
export type ChartFormat = 'bms' | 'bme' | 'bml' | 'pms' | 'bmc' | 'bmd' | 'bmson' | 'n2s';
const CHART_FORMATS: Record<string, ChartFormat> = {
  bms: 'bms',
  bme: 'bme',
  bml: 'bml',
  pms: 'pms',
  bmc: 'bmc',
  bmd: 'bmd',
  bmson: 'bmson',
  n2s: 'n2s',
};
export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase();
}

/** The chart format a path names, if any; `.lrs` / `.lrh` count as charts the scan does not read yet. */
export function chartFormatOf(path: string): ChartFormat | undefined {
  const extension = extensionOf(path);
  return Object.hasOwn(CHART_FORMATS, extension) ? CHART_FORMATS[extension] : undefined;
}
