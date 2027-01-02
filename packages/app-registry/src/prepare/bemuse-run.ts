import { readBlob } from '../storage/blob-read.ts';
import type { Rights } from '@be-music/registry-schema';
import {
  bemuseSongEntry,
  planBemuseChunks,
  writeBemuseChunkGroup,
  type BemuseAssetMetadata,
} from '@be-music/chart-writer';
import { runWithConcurrency } from '@be-music/shared-utils/core';
import { byteBudget, CONVERSION_BYTES_IN_FLIGHT, CONVERSIONS_IN_FLIGHT } from '../convert/converter.ts';
import { BEMUSE_OGG_RECIPE, inputExtensionOf, MAX_CONVERSION_INPUT_BYTES } from '../convert/recipes.ts';
import { noProgress, type ProgressReporter } from '../jobs/progress.ts';
import { leaseKeeper, R2_CONCURRENCY, type ClaimedJob, type JobRunner } from '../jobs/runner.ts';
import { MAX_CHART_BYTES, type ScanReport } from '../scan/analyze.ts';
import { planBemuseExport, type BemuseExclusion } from './bemuse-export.ts';
import type { StoredBlobReader } from './stored-blobs.ts';

/** Where a preparation's Bemuse export sits in the artifacts bucket, beside its manifest. */
export const bemuseExportPrefix = (draftId: string, generation: number, jobId: string) =>
  `drafts/${draftId}/prepared/${generation}/${jobId}/bemuse/`;

/**
 * The R2 key of a converted file: the recipe and the source's SHA-256 name it, so a conversion is stored once and a
 * rerun of the preparation reuses it (docs/registry-spec.md section 5.4).
 */
export const derivedKey = (recipeId: string, sha256: string) => `derived/${recipeId}/${sha256}`;

/** The manifest-relative URL of the export's song manifest (`distributions.bemuse.manifestURL`). */
export const BEMUSE_SONG_URL = 'bemuse/bemuse-song.json';

/** Why a draft that allows Bemuse delivery has no export. */
export type BemuseSkip = 'no-charts' | 'conversion-not-allowed' | 'no-converter' | 'sound-too-large';

export interface BemuseExportResult {
  chartIds: string[];
  excludedCharts: { path: string; reason: BemuseExclusion }[];
  skipped?: BemuseSkip;
  chunks: number;
  bytes: number;
}

const BEMUSE_CHART_FORMATS = new Set(['bms', 'bme', 'bml']);

/** Where a sound's Ogg Vorbis comes from: a blob that is one already, or a conversion of the source. */
export type BemuseSoundSource =
  | { name: string; from: 'blob'; sha256: string; size: number }
  | { name: string; from: 'conversion'; path: string; sha256: string; size: number };

/**
 * Where each sound of an export comes from: an Ogg file is packed as it is, one the download profile converted
 * (`vorbisSounds`, by the source's SHA-256) takes that, and any other is converted.
 */
export function bemuseSoundSources(
  sounds: readonly { name: string; sourcePath: string }[],
  files: ReadonlyMap<string, { sha256: string; size: number }>,
  vorbisSounds?: ReadonlyMap<string, { sha256: string; size: number }>,
): BemuseSoundSource[] {
  return sounds.map(({ name, sourcePath }) => {
    const { sha256, size } = files.get(sourcePath)!;
    if (inputExtensionOf(sourcePath) === 'ogg') return { name, from: 'blob', sha256, size };
    const vorbis = vorbisSounds?.get(sha256);
    if (vorbis !== undefined) return { name, from: 'blob', sha256: vorbis.sha256, size: vorbis.size };
    return { name, from: 'conversion', path: sourcePath, sha256, size };
  });
}

/** Why a planned export is not made, or undefined when it is. */
export function bemuseSkipReason(
  plan: { charts: readonly unknown[]; sounds: readonly { sourcePath: string }[] },
  files: ReadonlyMap<string, { size: number }>,
  sources: readonly BemuseSoundSource[],
  allowed: { derivatives: boolean; converter: boolean },
): BemuseSkip | undefined {
  if (plan.charts.length === 0) return 'no-charts';
  // Every sound is read whole, to convert it or to pack it into a chunk: one the Worker cannot hold skips the export
  // instead of failing the preparation, whose native profile needs none of this.
  if (plan.sounds.some((sound) => files.get(sound.sourcePath)!.size > MAX_CONVERSION_INPUT_BYTES)) {
    return 'sound-too-large';
  }
  if (!sources.some((source) => source.from === 'conversion')) return undefined;
  if (!allowed.derivatives) return 'conversion-not-allowed';
  return allowed.converter ? undefined : 'no-converter';
}

async function readBytes(bucket: R2Bucket, key: string): Promise<Uint8Array> {
  const object = await readBlob(bucket, key);
  if (object === null) throw new Error(`${key} is missing from the artifacts.`);
  return new Uint8Array(await object.arrayBuffer());
}

/**
 * Exports the draft for Bemuse (docs/registry-spec.md section 6): the charts it can play, unchanged, their sounds as
 * Ogg Vorbis packed into `.bemuse` chunks, and `bemuse-song.json`. Sounds already in Ogg are packed as they are;
 * the others take the Vorbis the download profile made of them (`vorbisSounds`), or are converted in the Container,
 * which the rights must allow (`derivatives`). Each conversion is stored
 * as soon as it is made, and the job's lease is renewed as it goes, so a long export survives a restart. Sounds are
 * converted `CONVERSIONS_IN_FLIGHT` at a time. Chunks are written one at a time, so the Worker never holds every sound
 * at once. Returns undefined when the rights do not ask
 * for Bemuse delivery. The files go to the blobs the preparation stored before (`blobs/<sha256>`); one the
 * preparation still holds in memory (`stored`) is taken from there, without a request.
 */
export async function exportBemuse(
  runner: JobRunner,
  job: ClaimedJob,
  input: {
    report: {
      files: readonly Pick<ScanReport['files'][number], 'path' | 'size' | 'sha256'>[];
      charts: readonly { path: string; format: string; md5: string; sha256: string }[];
    };
    chartIds: ReadonlyMap<string, string>;
    rights: Rights;
    track: { title: string; artist: string; genre?: string };
    blobKey: (sha256: string) => string;
    progress?: ProgressReporter;
    /** The Ogg Vorbis the download profile made of a sound, by the source's SHA-256: packed instead of converting. */
    vorbisSounds?: ReadonlyMap<string, { sha256: string; size: number }>;
    stored?: Pick<StoredBlobReader, 'kept'>;
  },
): Promise<BemuseExportResult | undefined> {
  if (!input.rights.bemuseDistribution) return undefined;
  const artifacts = runner.env.ARTIFACTS;
  if (artifacts === undefined) throw new Error('Storage is not configured.');
  const files = new Map(input.report.files.map((file) => [file.path, file]));
  /** A stored blob's bytes: from memory when `stored` kept them, otherwise read on its own. */
  const blobBytes = async (sha256: string, size: number): Promise<Uint8Array> =>
    input.stored?.kept(sha256, size) ?? readBytes(artifacts, input.blobKey(sha256));
  // A chart without an ID is in the release's own `excludedCharts`; every other one is exported or says why not.
  const delivered = input.report.charts.flatMap((chart) => {
    const chartId = input.chartIds.get(chart.path);
    return chartId === undefined ? [] : [{ chart, chartId }];
  });
  const bms = delivered.filter(({ chart }) => BEMUSE_CHART_FORMATS.has(chart.format));
  const isTooLarge = ({ chart }: (typeof bms)[number]) => (files.get(chart.path)?.size ?? 0) > MAX_CHART_BYTES;
  const exported = bms.filter((entry) => !isTooLarge(entry));
  const charts: { path: string; chartId: string; md5: string; bytes: Uint8Array }[] = Array.from({
    length: exported.length,
  });
  await runWithConcurrency(exported, R2_CONCURRENCY, async ({ chart, chartId }, index) => {
    const size = files.get(chart.path)?.size;
    charts[index] = {
      path: chart.path,
      chartId,
      md5: chart.md5,
      bytes: await (size === undefined
        ? readBytes(artifacts, input.blobKey(chart.sha256))
        : blobBytes(chart.sha256, size)),
    };
  });
  const plan = planBemuseExport(charts, files.keys());
  const excludedCharts: BemuseExportResult['excludedCharts'] = [
    ...plan.excluded,
    ...bms.filter(isTooLarge).map(({ chart }) => ({ path: chart.path, reason: 'too-large' as const })),
    ...delivered
      .filter(({ chart }) => !BEMUSE_CHART_FORMATS.has(chart.format))
      .map(({ chart }) => ({ path: chart.path, reason: 'not-bms' as const })),
  ].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const sources = bemuseSoundSources(plan.sounds, files, input.vorbisSounds);
  const converter = runner.converter;
  const skipped = bemuseSkipReason(plan, files, sources, {
    derivatives: input.rights.derivatives,
    converter: converter !== undefined,
  });
  if (skipped !== undefined) return { chartIds: [], excludedCharts, skipped, chunks: 0, bytes: 0 };

  // Where each sound's Ogg bytes are, and their size: the source blob, or its stored conversion. A blob has its
  // SHA-256, by which `stored` may hold it.
  const keys = new Map<string, { key: string; size: number; sha256?: string }>();
  // One stage counts every sound twice: once when its Ogg bytes are found or converted, once when it is packed.
  const progress = input.progress ?? noProgress;
  const steps = plan.sounds.length * 2;
  const keepLease = leaseKeeper(runner, job);
  // A source two names share is converted once.
  const sizes = new Map<string, Promise<number>>();
  const holding = byteBudget(CONVERSION_BYTES_IN_FLIGHT);
  const convertOnce = async (key: string, sourcePath: string, source: { sha256: string; size: number }) => {
    const head = await artifacts.head(key);
    if (head !== null) return head.size;
    // The source is held from its read to its result: the budget bounds what is in memory meanwhile.
    const output = await holding(source.size, async () => {
      const bytes = await readBytes(artifacts, input.blobKey(source.sha256));
      return converter!.convert(BEMUSE_OGG_RECIPE.recipeId, inputExtensionOf(sourcePath), bytes);
    });
    const stored = await artifacts.put(key, output, {
      httpMetadata: { contentType: BEMUSE_OGG_RECIPE.mediaType },
      customMetadata: { recipeId: BEMUSE_OGG_RECIPE.recipeId, toolchain: BEMUSE_OGG_RECIPE.toolchain },
    });
    return stored.size;
  };
  let found = 0;
  await runWithConcurrency(sources, CONVERSIONS_IN_FLIGHT, async (source) => {
    await keepLease();
    await progress('bemuse', found, steps);
    if (source.from === 'blob') {
      keys.set(source.name, { key: input.blobKey(source.sha256), size: source.size, sha256: source.sha256 });
    } else {
      const key = derivedKey(BEMUSE_OGG_RECIPE.recipeId, source.sha256);
      let size = sizes.get(key);
      if (size === undefined) {
        size = convertOnce(key, source.path, source);
        sizes.set(key, size);
      }
      keys.set(source.name, { key, size: await size });
    }
    found += 1;
  });

  const prefix = bemuseExportPrefix(job.draft_id, job.generation, job.id);
  const groups = planBemuseChunks(plan.sounds.map((sound) => ({ name: sound.name, size: keys.get(sound.name)!.size })));
  const metadata: BemuseAssetMetadata = { files: [], refs: [] };
  let bytes = 0;
  let packed = 0;
  for (const [index, names] of groups.entries()) {
    await keepLease();
    await progress('bemuse', plan.sounds.length + packed, steps);
    packed += names.length;
    const members: { name: string; bytes: Uint8Array }[] = Array.from({ length: names.length });
    await runWithConcurrency(names, R2_CONCURRENCY, async (name, member) => {
      const { key, size, sha256 } = keys.get(name)!;
      members[member] = {
        name,
        bytes: await (sha256 === undefined ? readBytes(artifacts, key) : blobBytes(sha256, size)),
      };
    });
    const { chunk, files: entries } = writeBemuseChunkGroup(index, members);
    await artifacts.put(`${prefix}assets/${chunk.path}`, chunk.bytes, {
      httpMetadata: { contentType: 'application/octet-stream' },
    });
    metadata.files.push(...entries);
    metadata.refs.push({ path: chunk.path, hash: chunk.hash });
    bytes += chunk.bytes.length;
  }
  const json = { httpMetadata: { contentType: 'application/json; charset=utf-8' } };
  // The author's names for the track come first; what the charts share fills in what the author left out.
  const song = bemuseSongEntry(plan.charts.map((chart) => chart.entry));
  const bytesOfChart = new Map(charts.map((chart) => [chart.path, chart.bytes]));
  // The index, the charts and the song manifest, several at once: none depends on another.
  await runWithConcurrency(
    [
      () => artifacts.put(`${prefix}assets/metadata.json`, JSON.stringify(metadata), json),
      ...plan.charts.map(
        (chart) => () =>
          artifacts.put(`${prefix}${chart.entry.file}`, bytesOfChart.get(chart.path)!, {
            httpMetadata: { contentType: 'text/plain' },
          }),
      ),
      () =>
        artifacts.put(
          `${prefix}bemuse-song.json`,
          JSON.stringify({
            ...song,
            title: input.track.title || song.title,
            artist: input.track.artist || song.artist,
            genre: input.track.genre ?? song.genre,
          }),
          json,
        ),
    ],
    R2_CONCURRENCY,
    async (put) => {
      await put();
    },
  );
  return {
    chartIds: plan.charts.map((chart) => chart.chartId),
    excludedCharts,
    chunks: groups.length,
    bytes,
  };
}
