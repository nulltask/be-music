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

/** Play mode layout ids, fewest keys first; one without a key count comes last. */
const byKeys = (a: string, b: string) => {
  const order = (mode: string) => modeKeys(mode) ?? Number.POSITIVE_INFINITY;
  const [keysA, keysB] = [order(a), order(b)];
  return keysA === keysB ? a.localeCompare(b) : keysA - keysB;
};

/** What a chart list is ordered by: a page has the level and the difficulty as numbers or as their labels. */
interface ListedChart {
  mode?: string | null | undefined;
  level?: number | string | null | undefined;
  difficulty?: number | string | null | undefined;
}

/** `charts` as a page lists them: by key mode, then level, then difficulty. One that lacks a value comes after those with it. */
export function chartsInOrder<T extends ListedChart>(charts: readonly T[], pathOf: (chart: T) => string): T[] {
  const number = (value: ListedChart['level']) => {
    const read = value === null || value === undefined || value === '' ? Number.NaN : Number(value);
    return Number.isNaN(read) ? Number.POSITIVE_INFINITY : read;
  };
  const ascending = (a: number | string, b: number | string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...charts].sort(
    (a, b) =>
      byKeys(a.mode ?? '', b.mode ?? '') ||
      ascending(number(a.level), number(b.level)) ||
      ascending(number(a.difficulty), number(b.difficulty)) ||
      ascending(pathOf(a), pathOf(b)),
  );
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
  return { modes: [...modes].sort(byKeys), level };
}
