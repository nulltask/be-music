import { chartGroupFolders, levelFolders, type LibraryChart, type LibraryFolder } from '@be-music/player-scene-model';
import type { CatalogChart } from '@be-music/registry-schema';
import { playerText } from '../player-copy.ts';
import { registryChartRowId } from './registry-catalog-charts.ts';
import type { OfferedEntry } from './registry-offer.ts';

/*
 * The views of the Registry's newest releases on the built-in select screen: today's picks, and the releases by level,
 * genre, BPM, artist, creator, title and year. They are made of the releases read so far; while one is open, the pages
 * left are read (`LibraryFolder.readWhole`), so that no group lacks a release the Registry lists.
 */

export type LevelRange = readonly [number, number];

/** How many charts of each key mode a day's picks hold, so that a key filter leaves as many. */
export const DAILY_PICKS = 10;

/** What a view says of reading on: every view and every group in it asks for the rest. */
export type ReadOn = Pick<LibraryFolder, 'moreId' | 'readWhole' | 'loading'>;

interface OfferedFacts {
  readonly offered: OfferedEntry;
  readonly chart: CatalogChart;
}

function factsById(releases: readonly OfferedEntry[]): Map<string, OfferedFacts> {
  const facts = new Map<string, OfferedFacts>();
  for (const offered of releases)
    for (const chart of offered.entry.charts ?? [])
      facts.set(registryChartRowId(offered.issuer, offered.entry.releaseId, chart.chartId), { offered, chart });
  return facts;
}

function chartsInRange(charts: readonly LibraryChart[], [min, max]: LevelRange): LibraryChart[] {
  return charts.filter((chart) => {
    const raw = chart.playLevel;
    if (raw === undefined || String(raw).trim() === '') return false;
    const value = Number(raw);
    return Number.isFinite(value) && value >= min && value <= max;
  });
}

/** The player's calendar day, which the picks change with. */
export function dayOf(nowMs: number): string {
  const date = new Date(nowMs);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-');
}

/** A 32-bit hash (FNV-1a, its bits mixed at the end, since near texts must not give near places). */
function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
}

/**
 * The picks of `day`: {@link DAILY_PICKS} charts of each key mode, each of another release, in an order of that day.
 * The same day gives the same picks of the same charts, whatever order they come in.
 */
export function dailyPicks(
  charts: readonly LibraryChart[],
  releases: readonly OfferedEntry[],
  day: string,
): LibraryChart[] {
  const facts = factsById(releases);
  const placed = charts
    .map((chart) => ({ chart, place: hashOf(`${day}:${chart.id}`) }))
    .sort((a, b) => a.place - b.place || (a.chart.id < b.chart.id ? -1 : 1));
  const taken = new Map<string, Set<string>>();
  return placed.flatMap(({ chart }) => {
    const known = facts.get(chart.id);
    if (known === undefined) return [];
    const mode = known.chart.mode.startsWith('9-') ? '9' : known.chart.mode;
    const ofMode = taken.get(mode) ?? new Set<string>();
    taken.set(mode, ofMode);
    const { releaseId } = known.offered.entry;
    if (ofMode.size >= DAILY_PICKS || ofMode.has(releaseId)) return [];
    ofMode.add(releaseId);
    return [chart];
  });
}

/** One folder per Publisher, by name; Publishers who share a name are numbered in the order they are listed. */
function creatorFolders(charts: readonly LibraryChart[], facts: ReadonlyMap<string, OfferedFacts>): LibraryFolder[] {
  const creators = new Map<string, { name: string; kind: 'artist' | 'team'; charts: LibraryChart[] }>();
  for (const chart of charts) {
    const publisher = facts.get(chart.id)?.offered.entry.publisher;
    if (publisher === undefined) continue;
    const listed = creators.get(publisher.id);
    if (listed) listed.charts.push(chart);
    else creators.set(publisher.id, { name: publisher.name, kind: publisher.kind, charts: [chart] });
  }
  const used = new Set<string>();
  const collator = new Intl.Collator('ja', { numeric: true });
  return [...creators.values()]
    .map(({ name, kind, charts }) => {
      let label = name;
      for (let n = 2; used.has(label); n += 1) label = `${name} (${n})`;
      used.add(label);
      return { label, kind, charts };
    })
    .sort((a, b) => collator.compare(a.label, b.label));
}

/** One folder per year, the latest first, then the charts without one. */
function yearFolders(
  charts: readonly LibraryChart[],
  yearOf: (id: string) => number | undefined,
  unknown: string,
): LibraryFolder[] {
  const years = new Map<number, LibraryChart[]>();
  for (const chart of charts) {
    const year = yearOf(chart.id) ?? 0;
    const listed = years.get(year);
    if (listed) listed.push(chart);
    else years.set(year, [chart]);
  }
  return [...years]
    .sort(([a], [b]) => b - a)
    .map(([year, listed]) => ({ label: year ? String(year) : unknown, charts: listed, ordered: true }));
}

/** The views of `charts`, the rows of `releases` the player did not hide, in the order they are listed. */
export function registryViews(input: {
  readonly charts: readonly LibraryChart[];
  readonly releases: readonly OfferedEntry[];
  /** The levels the player set for Your Level and the picks. */
  readonly range: LevelRange | undefined;
  /** The day the picks are of ({@link dayOf}). */
  readonly day: string;
  /** The Most played folder, which the Scoreboard tells. */
  readonly popular: LibraryFolder | undefined;
  readonly more: ReadOn;
}): LibraryFolder[] {
  const { charts, releases, range, popular, more } = input;
  if (charts.length === 0) return [];
  const labels = playerText().selectCategories;
  const facts = factsById(releases);
  const readOn = (view: LibraryFolder): LibraryFolder => ({
    ...view,
    ...more,
    ...(view.folders ? { folders: view.folders.map((group) => ({ ...group, ...more })) } : {}),
  });
  const grouped = (label: string, folders: readonly LibraryFolder[]) =>
    readOn({ label, charts: [], ordered: true, folders });
  const inRange = range === undefined ? charts : chartsInRange(charts, range);
  const level =
    range === undefined
      ? grouped(
          labels.byLevel,
          levelFolders(charts, labels).map((folder) => ({ ...folder, ordered: true as const })),
        )
      : readOn({
          label: labels.yourLevel,
          charts: inRange,
          ordered: true,
          emptyLabel: labels.nothingListed,
          chartNotes: new Map(inRange.map(({ id }) => [id, `${labels.yourLevel} · ${range[0]}–${range[1]}`])),
        });
  const [title, artist, genre, bpm] = chartGroupFolders(
    charts,
    labels,
    (chart) => facts.get(chart.id)?.offered.genre ?? chart.genre,
  ).map(readOn) as [LibraryFolder, LibraryFolder, LibraryFolder, LibraryFolder];
  return [
    readOn({
      label: labels.dailyPicks,
      charts: dailyPicks(inRange, releases, input.day),
      ordered: true,
      emptyLabel: labels.nothingListed,
    }),
    ...(popular === undefined ? [] : [popular]),
    level,
    genre,
    bpm,
    artist,
    grouped(labels.byCreator, creatorFolders(charts, facts)),
    title,
    grouped(
      labels.byProductionYear,
      yearFolders(charts, (id) => facts.get(id)?.offered.productionYear, labels.unknownYear),
    ),
    grouped(
      labels.byYear,
      yearFolders(charts, (id) => facts.get(id)?.offered.publicationYear, labels.unknownYear),
    ),
  ];
}
