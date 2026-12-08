import type { Rights } from '@be-music/registry-schema';
import {
  bemuseSongEntry,
  planBemuseChunks,
  writeBemuseChunkGroup,
  type BemuseAssetMetadata,
} from '@be-music/chart-writer';
import { BEMUSE_OGG_RECIPE, inputExtensionOf, MAX_CONVERSION_INPUT_BYTES } from '../convert/recipes.ts';
import { noProgress, type ProgressReporter } from '../jobs/progress.ts';
import { extendLease, leaseKeeper, type ClaimedJob, type JobRunner } from '../jobs/runner.ts';
import type { ScanReport } from '../scan/analyze.ts';
import { planBemuseExport, type BemuseExclusion } from './bemuse-export.ts';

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

/** Conversions between two lease renewals. */
const CONVERSIONS_PER_LEASE = 8;

const BEMUSE_CHART_FORMATS = new Set(['bms', 'bme', 'bml']);

async function readBytes(bucket: R2Bucket, key: string): Promise<Uint8Array> {
  const object = await bucket.get(key);
  if (object === null) throw new Error(`${key} is missing from the artifacts.`);
  return new Uint8Array(await object.arrayBuffer());
}

/**
 * Exports the draft for Bemuse (docs/registry-spec.md section 6): the charts it can play, unchanged, their sounds as
 * Ogg Vorbis packed into `.bemuse` chunks, and `bemuse-song.json`. Sounds already in Ogg are packed as they are;
 * the others are converted in the Container, which the rights must allow (`derivatives`). Each conversion is stored
 * as soon as it is made, and the job's lease is renewed as it goes, so a long export survives a restart. Chunks are
 * written one at a time, so the Worker never holds every sound at once. Returns undefined when the rights do not ask
 * for Bemuse delivery. The files go to the blobs the preparation stored before (`blobs/<sha256>`).
 */
export async function exportBemuse(
  runner: JobRunner,
  job: ClaimedJob,
  input: {
    report: ScanReport;
    chartIds: ReadonlyMap<string, string>;
    rights: Rights;
    track: { title: string; artist: string; genre?: string };
    blobKey: (sha256: string) => string;
    progress?: ProgressReporter;
  },
): Promise<BemuseExportResult | undefined> {
  if (!input.rights.bemuseDistribution) return undefined;
  const artifacts = runner.env.ARTIFACTS;
  if (artifacts === undefined) throw new Error('Storage is not configured.');
  const files = new Map(input.report.files.map((file) => [file.path, file]));
  const charts = [];
  for (const chart of input.report.charts) {
    const chartId = input.chartIds.get(chart.path);
    if (chartId === undefined || !BEMUSE_CHART_FORMATS.has(chart.format)) continue;
    charts.push({
      path: chart.path,
      chartId,
      md5: chart.md5,
      bytes: await readBytes(artifacts, input.blobKey(chart.sha256)),
    });
  }
  const plan = planBemuseExport(charts, files.keys());
  const skip = (skipped: BemuseSkip): BemuseExportResult => ({
    chartIds: [],
    excludedCharts: plan.excluded,
    skipped,
    chunks: 0,
    bytes: 0,
  });
  if (plan.charts.length === 0) return skip('no-charts');
  // Every sound is read whole, to convert it or to pack it into a chunk: one the Worker cannot hold skips the export
  // instead of failing the preparation, whose native profile needs none of this.
  if (plan.sounds.some((sound) => files.get(sound.sourcePath)!.size > MAX_CONVERSION_INPUT_BYTES)) {
    return skip('sound-too-large');
  }
  const converted = plan.sounds.filter((sound) => inputExtensionOf(sound.sourcePath) !== 'ogg');
  if (converted.length > 0 && !input.rights.derivatives) return skip('conversion-not-allowed');
  const converter = runner.converter;
  if (converted.length > 0 && converter === undefined) return skip('no-converter');

  // Where each sound's Ogg bytes are, and their size: the source blob, or its stored conversion.
  const keys = new Map<string, { key: string; size: number }>();
  let conversions = 0;
  // One stage counts every sound twice: once when its Ogg bytes are found or converted, once when it is packed.
  const progress = input.progress ?? noProgress;
  const steps = plan.sounds.length * 2;
  for (const [index, sound] of plan.sounds.entries()) {
    await progress('bemuse', index, steps);
    const source = files.get(sound.sourcePath)!;
    if (inputExtensionOf(sound.sourcePath) === 'ogg') {
      keys.set(sound.name, { key: input.blobKey(source.sha256), size: source.size });
      continue;
    }
    const key = derivedKey(BEMUSE_OGG_RECIPE.recipeId, source.sha256);
    let head = await artifacts.head(key);
    if (head === null) {
      const bytes = await readBytes(artifacts, input.blobKey(source.sha256));
      const output = await converter!.convert(BEMUSE_OGG_RECIPE.recipeId, inputExtensionOf(sound.sourcePath), bytes);
      head = await artifacts.put(key, output, {
        httpMetadata: { contentType: BEMUSE_OGG_RECIPE.mediaType },
        customMetadata: { recipeId: BEMUSE_OGG_RECIPE.recipeId, toolchain: BEMUSE_OGG_RECIPE.toolchain },
      });
      conversions += 1;
      if (conversions % CONVERSIONS_PER_LEASE === 0 && !(await extendLease(runner, job))) {
        throw new Error('The job was cancelled or claimed again.');
      }
    }
    keys.set(sound.name, { key, size: head.size });
  }

  const prefix = bemuseExportPrefix(job.draft_id, job.generation, job.id);
  const groups = planBemuseChunks(plan.sounds.map((sound) => ({ name: sound.name, size: keys.get(sound.name)!.size })));
  const metadata: BemuseAssetMetadata = { files: [], refs: [] };
  let bytes = 0;
  const keepLease = leaseKeeper(runner, job);
  let packed = 0;
  for (const [index, names] of groups.entries()) {
    await keepLease();
    await progress('bemuse', plan.sounds.length + packed, steps);
    packed += names.length;
    const members = [];
    for (const name of names) members.push({ name, bytes: await readBytes(artifacts, keys.get(name)!.key) });
    const { chunk, files: entries } = writeBemuseChunkGroup(index, members);
    await artifacts.put(`${prefix}assets/${chunk.path}`, chunk.bytes, {
      httpMetadata: { contentType: 'application/octet-stream' },
    });
    metadata.files.push(...entries);
    metadata.refs.push({ path: chunk.path, hash: chunk.hash });
    bytes += chunk.bytes.length;
  }
  const json = { httpMetadata: { contentType: 'application/json; charset=utf-8' } };
  await artifacts.put(`${prefix}assets/metadata.json`, JSON.stringify(metadata), json);
  for (const chart of plan.charts) {
    const bytesOfChart = charts.find((candidate) => candidate.path === chart.path)!.bytes;
    await artifacts.put(`${prefix}${chart.entry.file}`, bytesOfChart, { httpMetadata: { contentType: 'text/plain' } });
  }
  // The author's names for the track come first; what the charts share fills in what the author left out.
  const song = bemuseSongEntry(plan.charts.map((chart) => chart.entry));
  await artifacts.put(
    `${prefix}bemuse-song.json`,
    JSON.stringify({
      ...song,
      title: input.track.title || song.title,
      artist: input.track.artist || song.artist,
      genre: input.track.genre ?? song.genre,
    }),
    json,
  );
  return {
    chartIds: plan.charts.map((chart) => chart.chartId),
    excludedCharts: plan.excluded,
    chunks: groups.length,
    bytes,
  };
}
