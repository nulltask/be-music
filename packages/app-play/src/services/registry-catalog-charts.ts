import { computeChartFingerprint, type ChartPlayVariant } from '@be-music/chart-model';
import { createEmptyJSON } from '@be-music/chart-source';
import {
  BrowserChartCollectionStore,
  resolveChartSource,
  seedChartFileHashes,
  type BrowserAssetSource,
  type BrowserChartCollection,
} from '@be-music/player-browser/collection';
import { seedLibraryChartPlayVariant, type LibraryChart } from '@be-music/player-scene-model';
import type { CatalogChart, CatalogEntry } from '@be-music/registry-schema';
import { readRegistryReleaseFiles, registryReleaseFolder } from './registry-releases.ts';

interface CatalogChartLoad {
  row: LibraryChart;
  source?: BrowserAssetSource;
  pending?: Promise<BrowserAssetSource>;
  load: () => Promise<BrowserAssetSource>;
}

/** The listed charts and the sources opened by activating them. Unlisted rows and their sources leave the collection. */
export class RegistryCatalogCharts {
  private listed = new Map<string, CatalogChartLoad>();
  private readonly pending = new WeakMap<LibraryChart, CatalogChartLoad>();

  public get charts(): LibraryChart[] {
    return [...this.listed.values()].map(({ row }) => row);
  }

  private readonly read: typeof readRegistryReleaseFiles;

  public constructor(read = readRegistryReleaseFiles) {
    this.read = read;
  }

  public replace(entries: readonly { issuer: string; entry: CatalogEntry }[]): boolean {
    const listed = new Map<string, CatalogChartLoad>();
    for (const { issuer, entry } of entries) {
      for (const summary of entry.charts ?? []) {
        const id = `registry:${issuer}:${entry.releaseId}:${entry.manifestDigest}:${summary.chartId}`;
        if (listed.has(id)) continue;
        const found = this.listed.get(id);
        if (found !== undefined) {
          listed.set(id, found);
          continue;
        }
        const row = this.toRow(id, entry, summary);
        const load = { row, load: () => this.open(row, summary, issuer, entry) };
        listed.set(id, load);
        this.pending.set(row, load);
      }
    }
    const changed = this.listed.size !== listed.size || [...listed.keys()].some((id) => !this.listed.has(id));
    this.listed = listed;
    return changed;
  }

  public needsLoading(chart: LibraryChart): boolean {
    const entry = this.pending.get(chart);
    return entry !== undefined && (entry.source === undefined || !this.listed.has(chart.id));
  }

  public async load(chart: LibraryChart): Promise<void> {
    const entry = this.pending.get(chart);
    if (entry === undefined) return;
    if (!this.listed.has(chart.id)) throw new Error('The chart is no longer listed.');
    if (entry.source !== undefined) return;
    entry.pending ??= entry.load();
    try {
      const source = await entry.pending;
      if (!this.listed.has(chart.id)) throw new Error('The chart is no longer listed.');
      entry.source = source;
    } finally {
      entry.pending = undefined;
    }
  }

  public withCollection(collection: BrowserChartCollection): BrowserChartCollection {
    return {
      ...collection,
      charts: [...collection.charts.filter(({ id }) => !id.startsWith('registry:')), ...this.charts],
      sources: [
        ...collection.sources.filter(({ id }) => !id.startsWith('registry:')),
        ...[...this.listed.values()].flatMap(({ source }) => (source === undefined ? [] : [source])),
      ],
    };
  }

  private toRow(id: string, entry: CatalogEntry, summary: CatalogChart): LibraryChart {
    const folder = registryReleaseFolder({ releaseId: entry.releaseId, track: entry });
    const chartPath = `${folder}/${summary.sourcePath}`;
    const chart = createEmptyJSON(summary.format === 'bmson' ? 'bmson' : 'bms');
    Object.assign(chart.metadata, {
      title: summary.title,
      subtitle: summary.subtitle,
      artist: summary.artist ?? entry.artist,
      difficulty: summary.difficulty,
      playLevel: summary.level,
      bpm: summary.bpm?.initial ?? chart.metadata.bpm,
    });
    const row: LibraryChart = {
      id,
      sourceId: id,
      sourceLabel: folder,
      sourceKind: 'files',
      chartPath,
      directoryLabel: folder,
      fileLabel: summary.sourcePath.split('/').at(-1)!,
      title: summary.title,
      subtitle: summary.subtitle,
      artist: summary.artist ?? entry.artist,
      playLevel: summary.level,
      bpm: summary.bpm?.initial,
      totalNotes: summary.noteCount?.value ?? 0,
      chart,
    };
    const variant = summary.mode.startsWith('9-') ? '9' : summary.mode;
    if (variant.startsWith('generic-')) chart.bmson.info = { modeHint: `${variant}keys` };
    else seedLibraryChartPlayVariant(row, variant as ChartPlayVariant);
    seedChartFileHashes(chart, { sha256: summary.sha256, md5: summary.md5 });
    return row;
  }

  private async open(row: LibraryChart, summary: CatalogChart, issuer: string, entry: CatalogEntry) {
    const release = await this.read(entry.manifestURL, {
      chartIds: [summary.chartId],
      expectedRelease: { issuer, releaseId: entry.releaseId, manifestDigest: entry.manifestDigest },
    });
    const chart = release.manifest.charts.find(({ chartId }) => chartId === summary.chartId);
    if (
      chart === undefined ||
      chart.sha256 !== summary.sha256 ||
      chart.sourcePath !== summary.sourcePath ||
      chart.md5 !== summary.md5 ||
      chart.chartFingerprint !== summary.chartFingerprint
    ) {
      throw new Error('The chart does not match the catalog summary.');
    }
    const collection = await new BrowserChartCollectionStore().loadFromFiles(release.files);
    const parsed = collection.charts[0];
    const source = parsed === undefined ? undefined : resolveChartSource(collection, parsed);
    if (parsed === undefined || source === undefined) throw new Error('Could not open the selected Registry chart.');
    const fingerprint = computeChartFingerprint(parsed.chart, { chartPath: parsed.chartPath });
    if (fingerprint !== chart.chartFingerprint) {
      console.warn(
        `Registry chart ${summary.chartId} reads as ${fingerprint}, the manifest says ${chart.chartFingerprint}`,
      );
    }
    seedChartFileHashes(parsed.chart, { sha256: chart.sha256, md5: chart.md5 });
    Object.assign(row, { chart: parsed.chart, chartPath: parsed.chartPath, totalNotes: parsed.totalNotes });
    return { ...source, id: row.sourceId };
  }
}
