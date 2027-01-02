import { isSystemMetadata } from './system-metadata.ts';

/**
 * The chart formats the Registry reads. `mbm` is MacBeat's: BMS that uses `#WAVCMD`. `bmc` and `bmd` are KaleidBeat's: BMS with its extension commands, and BMS
 * whose `#WAVxx` may define a synthesizer sound instead of naming a file, read with its object IDs in base 62.
 */
export const CHART_FORMATS = ['bms', 'bme', 'bml', 'pms', 'mbm', 'bmc', 'bmd', 'bmson', 'n2s'] as const;
export type ChartFormat = (typeof CHART_FORMATS)[number];

export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase();
}

/** The chart format a path names, if any, which the metadata macOS and Windows write beside a chart has none of; `.lrs` / `.lrh` count as charts the scan does not read yet. */
export function chartFormatOf(path: string): ChartFormat | undefined {
  if (isSystemMetadata(path)) return undefined;
  const extension = extensionOf(path);
  return CHART_FORMATS.find((format) => format === extension);
}
