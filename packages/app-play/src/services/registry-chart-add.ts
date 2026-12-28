import { isRegistryIssuer } from '../service-links.ts';
import { parseRegistryChartRowId } from './registry-catalog-charts.ts';
import type { RegistryChartRef, RegistryReleaseRoutes } from './registry-folders.ts';

/** What {@link addableRegistryChart} asks of the library. */
export interface RegistryChartAddDeps {
  /** Whether the library lists a row of this ID (not only offered, kept or tried). */
  inLibrary(id: string): boolean;
  /** The Registry chart a chart file of a release only tried is (`RegistryReleaseRoutes.triedChartOf`). */
  triedChartOf(chartPath: string): RegistryChartRef | undefined;
  /** The player's own Registry: only its charts can be added, through a chart subscription. */
  registryOrigin: string;
}

/**
 * The Registry chart a row offers to add to the library (select-library spec §6.4, ADR 0061): a chart of this
 * player's Registry that the library does not hold, whether a catalog only offers or keeps its row (Recent, Favorites,
 * Discover) or a play link only tried its release. `undefined` for a chart in the library, a local or Bemuse chart, a
 * chart of another Registry, and a chart a manifest gives no chart ID.
 */
export function addableRegistryChart(
  chart: { readonly id: string; readonly chartPath: string },
  deps: RegistryChartAddDeps,
): RegistryChartRef | undefined {
  const listed = parseRegistryChartRowId(chart.id);
  const ref = listed ?? deps.triedChartOf(chart.chartPath);
  if (ref === undefined || !isRegistryIssuer(ref.issuer, deps.registryOrigin)) return undefined;
  if (listed !== undefined && deps.inLibrary(chart.id)) return undefined;
  return ref;
}

const chartIdsByList = new WeakMap<readonly { readonly id: string }[], ReadonlySet<string>>();

/** The IDs of the charts the library lists, worked out once per list. */
function libraryChartIds(charts: readonly { readonly id: string }[]): ReadonlySet<string> {
  let ids = chartIdsByList.get(charts);
  if (ids === undefined) chartIdsByList.set(charts, (ids = new Set(charts.map((chart) => chart.id))));
  return ids;
}

/**
 * What the select screen's add panel offers for the chart under the cursor ({@link addableRegistryChart}): the chart
 * and its title, or `undefined` when there is nothing to add or no Registry to add it from.
 */
export function libraryAddOffer(
  chart: { readonly id: string; readonly chartPath: string; readonly title: string },
  library: {
    readonly collection: { readonly charts: readonly { readonly id: string }[] };
    readonly registryRoutes: Pick<RegistryReleaseRoutes, 'triedChartOf'>;
  },
  registryOrigin: string | undefined,
): { ref: RegistryChartRef; title: string } | undefined {
  if (registryOrigin === undefined) return undefined;
  const ref = addableRegistryChart(chart, {
    inLibrary: (id) => libraryChartIds(library.collection.charts).has(id),
    triedChartOf: (chartPath) => library.registryRoutes.triedChartOf(chartPath),
    registryOrigin,
  });
  return ref === undefined ? undefined : { ref, title: chart.title };
}
