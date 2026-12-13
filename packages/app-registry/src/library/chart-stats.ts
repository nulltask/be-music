import { readNativeCatalog, type CatalogContext } from '../catalogs/build.ts';

/** Only published catalog entries cross the service boundary. Alternate releases can carry the same chart. */
export async function catalogStatsPage(
  ctx: CatalogContext,
  kind: 'artist' | 'team' | 'track',
  id: string,
  page: number,
) {
  if (
    !['artist', 'team', 'track'].includes(kind) ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 100000 ||
    !/^([0-9a-f]{8}-)([0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)
  )
    return null;
  const catalog = await readNativeCatalog(ctx, { kind, id });
  if (!catalog) return null;
  const charts = new Map<string, string>();
  for (const entry of catalog.entries)
    for (const chart of entry.charts ?? []) {
      const title = [chart.title || entry.title, chart.subtitle].filter(Boolean).join(' ');
      charts.set(chart.chartFingerprint, title);
    }
  const size = 50;
  const start = (page - 1) * size;
  if (start && start >= charts.size) return null;
  return {
    name: catalog.target.name,
    total: charts.size,
    more: start + size < charts.size,
    charts: Array.from(charts)
      .slice(start, start + size)
      .map(([fingerprint, title]) => ({ fingerprint, title })),
  };
}
