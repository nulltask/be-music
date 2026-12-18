/** What a track's charts offer at a glance: their key modes and the span of their levels. */
export interface ChartSummary {
  /** Play mode layout ids (`7`, `14`, `9-pms`, `generic-6`), fewest keys first. */
  modes: string[];
  /** The lowest and highest level a chart gives; `null` when none gives one. */
  level: { min: number; max: number } | null;
}

/** How many keys a play mode layout id has (`9-pms` → 9, `generic-6` → 6). */
export function modeKeys(mode: string): number | undefined {
  const keys = /\d+/.exec(mode)?.[0];
  return keys === undefined ? undefined : Number(keys);
}

/** The key modes and level span of `charts`; a mode or level that is missing or not a number is skipped. */
export function summarizeCharts(charts: readonly { mode?: unknown; level?: unknown }[]): ChartSummary {
  const modes = new Set<string>();
  let level: ChartSummary['level'] = null;
  for (const chart of charts) {
    if (typeof chart.mode === 'string' && chart.mode !== '') modes.add(chart.mode);
    if (typeof chart.level === 'number' && Number.isFinite(chart.level)) {
      level =
        level === null
          ? { min: chart.level, max: chart.level }
          : { min: Math.min(level.min, chart.level), max: Math.max(level.max, chart.level) };
    }
  }
  const order = (mode: string) => modeKeys(mode) ?? Number.POSITIVE_INFINITY;
  return { modes: [...modes].sort((a, b) => order(a) - order(b) || a.localeCompare(b)), level };
}
