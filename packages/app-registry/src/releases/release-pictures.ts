import type { BMSReleaseManifestV0, RegistryChartPictures } from '@be-music/registry-schema';
import { resolveChartAssetKey, resolveChartBGAKey } from '@be-music/chart-model';
import type { Env } from '../env.ts';
import type { Row } from '../db/rows.ts';
import { caseInsensitiveLookup, parseChartBytes } from '../scan/analyze.ts';
import { blobKey } from '../storage/blob-key.ts';
import { readBlob } from '../storage/blob-read.ts';

/** The most charts read for a Release's pictures: its charts usually name the same ones. */
const MAX_CHARTS_READ = 4;
/** A larger chart or picture is not read. */
const MAX_BYTES = 8 * 1024 * 1024;

type Chart = BMSReleaseManifestV0['charts'][number];

async function bytesOf(bucket: R2Bucket, sha256: string): Promise<Uint8Array | undefined> {
  const file = await readBlob(bucket, blobKey(sha256));
  if (file === null) return undefined;
  if (file.size > MAX_BYTES) {
    await file.body.cancel();
    return undefined;
  }
  return new Uint8Array(await file.arrayBuffer());
}

/**
 * What the charts of a Release show before a play, of its first chart that names a picture, or of the chart
 * `chartFingerprint` alone. A manifest gives the banner but not which image is the stage file, so the chart file says.
 * The caller checks that the reader may see the Release. Nothing that is missing or unreadable fails: a page's picture
 * does without it.
 */
export async function releasePictures(
  env: Pick<Env, 'DB' | 'ARTIFACTS'>,
  releaseId: string,
  chartFingerprint?: string,
): Promise<RegistryChartPictures> {
  const bucket = env.ARTIFACTS;
  const release = await env.DB.prepare('select manifest_key from releases where id = ?')
    .bind(releaseId)
    .first<Row<'releases', 'manifest_key'>>();
  if (bucket === undefined || release === null) return {};
  try {
    const manifest = await (await bucket.get(release.manifest_key))?.json<BMSReleaseManifestV0>();
    if (manifest === undefined) return {};
    const delivered = new Set(manifest.profiles.flatMap(({ chartIds }) => chartIds));
    const charts = manifest.charts.filter(
      (chart) =>
        delivered.has(chart.chartId) && (chartFingerprint === undefined || chart.chartFingerprint === chartFingerprint),
    );
    const digestOf = imageDigests(manifest);
    for (const chart of charts.slice(0, MAX_CHARTS_READ)) {
      const pictures = await chartPictures(bucket, chart, digestOf);
      if (pictures.stageFile !== undefined || pictures.banner !== undefined) return pictures;
    }
  } catch (error) {
    console.warn(`The pictures of Release ${releaseId} were not read`, error);
  }
  return {};
}

/** The digest of the file to show for each source path: the one converted for browsers, or else the original. */
function imageDigests(manifest: BMSReleaseManifestV0): Map<string, string> {
  const digests = new Map(manifest.sourceFiles.map((file) => [file.path, file.sha256]));
  for (const { assets } of manifest.profiles)
    for (const { sourcePath, blob } of assets)
      if (blob?.mediaType.startsWith('image/')) digests.set(sourcePath, blob.sha256);
  return digests;
}

async function chartPictures(
  bucket: R2Bucket,
  chart: Chart,
  digests: ReadonlyMap<string, string>,
): Promise<RegistryChartPictures> {
  // The Registry scans no `.lrx`; only the schema knows the format.
  const file = chart.format === 'lrx' ? undefined : await bytesOf(bucket, chart.sha256);
  if (file === undefined || chart.format === 'lrx') return {};
  const { metadata } = parseChartBytes(chart.format, file).chart;
  const lookup = caseInsensitiveLookup(digests.keys());
  const read = async (image: string | undefined) => {
    if (image === undefined || image.trim() === '') return undefined;
    const key =
      resolveChartAssetKey(chart.sourcePath, image, lookup) ?? resolveChartBGAKey(chart.sourcePath, image, lookup)?.key;
    const digest = key === undefined ? undefined : digests.get(key);
    return digest === undefined ? undefined : bytesOf(bucket, digest);
  };
  const stageFile = (await read(metadata.stageFile)) ?? (await read(metadata.backBMP));
  const banner = await read(metadata.banner);
  return { ...(stageFile === undefined ? {} : { stageFile }), ...(banner === undefined ? {} : { banner }) };
}
