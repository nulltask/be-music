/** What a chart of a new Release is known by when its ID is looked for among the earlier Releases'. */
export interface ReleasedChart {
  chartId: string;
  sourcePath: string;
  sha256: string;
}

/**
 * The chart IDs an update keeps, by the chart ID its draft gave: a chart of the new Release takes the ID of the earlier
 * Releases' chart at the same path, or else of the one with the same bytes, so courses and scores keep pointing at it
 * (section 4.2). Every path is matched before any bytes, so a copy of the earlier file at another path does not take the
 * ID of the chart that kept its path. `earlier` lists the latest Release's charts first, whose match comes first.
 */
export function matchCarriedCharts(
  charts: readonly ReleasedChart[],
  earlier: readonly ReleasedChart[],
): Map<string, string> {
  const carried = new Map<string, string>();
  const taken = new Set<string>();
  for (const key of ['sourcePath', 'sha256'] as const) {
    // The charts without an ID yet under each path or hash, the first of them last, to take them off the end.
    const waiting = new Map<string, ReleasedChart[]>();
    for (const chart of [...charts].reverse()) {
      const list = waiting.get(chart[key]);
      if (list === undefined) waiting.set(chart[key], [chart]);
      else list.push(chart);
    }
    for (const row of earlier) {
      if (taken.has(row.chartId)) continue;
      const list = waiting.get(row[key]);
      let chart = list?.pop();
      while (chart !== undefined && carried.has(chart.chartId)) chart = list?.pop();
      if (chart === undefined) continue;
      carried.set(chart.chartId, row.chartId);
      taken.add(row.chartId);
    }
  }
  return carried;
}
