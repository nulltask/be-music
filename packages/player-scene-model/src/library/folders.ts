import type { Library, LibraryChart, LibraryFolder } from './entries.ts';

/**
 * `localeCompare(…, 'ja')` as one collator: the same order, without setting up a collator for each of the thousands of
 * comparisons a large library's folder sort makes.
 */
const JAPANESE_COLLATOR = new Intl.Collator('ja');

/**
 * Groups a flat chart list into top-level folders for the select screen's root list. The grouping key is the **first
 * segment** of each chart's `directoryLabel` (relative to its source), so a chart at `LunaticCrave/SongA/song.bms`
 * lands in the `LunaticCrave` folder. Charts without a directory (a single dropped file) fall back to their source
 * label so they still appear under a sensible group.
 *
 * The folders are sorted by label in Japanese-aware locale order, matching how LR2 sorts folders alphabetically. Each
 * folder's charts keep their original order, which keeps a chart set's difficulty sequence stable inside the folder.
 */
export function groupChartsByFolder(charts: readonly LibraryChart[]): LibraryFolder[] {
  const buckets = new Map<string, LibraryChart[]>();
  for (const chart of charts) {
    const label = chartFolderLabel(chart);
    const bucket = buckets.get(label) ?? [];
    bucket.push(chart);
    buckets.set(label, bucket);
  }
  return [...buckets.entries()]
    .map(([label, entries]): LibraryFolder => ({
      label,
      charts: entries,
      ...(entries.every((chart) => chart.bemuseServer) ? { kind: 'bemuse-server' } : {}),
    }))
    .sort((left, right) => JAPANESE_COLLATOR.compare(left.label, right.label));
}

/** The label of the root folder `chart` is listed in ({@link groupChartsByFolder}). */
export function chartFolderLabel(chart: LibraryChart): string {
  const dir = chart.directoryLabel;
  if (!dir) {
    return chart.sourceLabel;
  }
  const slash = dir.indexOf('/');
  return slash >= 0 ? dir.slice(0, slash) : dir;
}

interface RootFoldersMemo {
  courseFolders: Library['courseFolders'];
  bemuseServerFolders: Library['bemuseServerFolders'];
  folders: readonly LibraryFolder[];
}

/** Root folder lists, per chart list, for the course folders they were last built with. */
const ROOT_FOLDERS = new WeakMap<readonly LibraryChart[], RootFoldersMemo>();

/**
 * The folder bars at the root of `library`: its chart folders ({@link groupChartsByFolder}), then its course folders. A
 * folder of folders among them labelled as a chart folder takes that folder's place, so a host can list a source's charts in folders of
 * its own (the Be-Music Registry's by kind). Kept per chart list, so a select screen that reads it every frame groups
 * the charts once per library.
 */
export function libraryRootFolders(library: Library): readonly LibraryFolder[] {
  // Only the memo lookup lives here: a select screen calls this every frame, and the engine inlines a body this small.
  if (library.rootFolders !== undefined) return library.rootFolders;
  const memo = ROOT_FOLDERS.get(library.charts);
  const { bemuseServerFolders, courseFolders } = library;
  if (memo !== undefined && memo.courseFolders === courseFolders && memo.bemuseServerFolders === bemuseServerFolders) {
    return memo.folders;
  }
  return buildRootFolders(library);
}

function buildRootFolders(library: Library): readonly LibraryFolder[] {
  const { bemuseServerFolders, courseFolders } = library;
  const chartFolders = groupChartsByFolder(library.charts);
  const labels = new Set(chartFolders.map(({ label }) => label));
  for (const label of bemuseServerFolders ?? []) {
    if (labels.has(label)) continue;
    labels.add(label);
    chartFolders.push({ label, kind: 'bemuse-server', charts: [], disabled: true });
  }
  if (bemuseServerFolders?.length)
    chartFolders.sort((left, right) => JAPANESE_COLLATOR.compare(left.label, right.label));
  const replacing = new Map(
    (courseFolders ?? []).flatMap((folder) => (folder.folders === undefined ? [] : [[folder.label, folder] as const])),
  );
  const folders = [
    ...chartFolders.map((folder) => replacing.get(folder.label) ?? folder),
    ...(courseFolders ?? []).filter((folder) => !(replacing.has(folder.label) && labels.has(folder.label))),
  ];
  ROOT_FOLDERS.set(library.charts, { courseFolders, bemuseServerFolders, folders });
  return folders;
}
