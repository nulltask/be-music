export type ChartFormat = 'bms' | 'bme' | 'bml' | 'pms' | 'bmson' | 'n2s';
const CHART_FORMATS: Record<string, ChartFormat> = {
  bms: 'bms',
  bme: 'bme',
  bml: 'bml',
  pms: 'pms',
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
