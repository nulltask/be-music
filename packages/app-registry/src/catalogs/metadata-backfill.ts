import { readBlob } from '../storage/blob-read.ts';
import {
  computeManifestDigest,
  createUUIDv7,
  UUID_V7_RANDOM_BYTES,
  validateBMSReleaseManifest,
  type BMSReleaseManifestV0,
} from '@be-music/registry-schema';
import { sha256HexAsync } from '@be-music/shared-utils/hash';
import type { Env } from '../env.ts';
import { readIntake } from '../operations/intake.ts';
import { selectionStats } from '../prepare/manifest.ts';
import { blobKey } from '../prepare/run.ts';
import { releaseManifestKey } from '../releases/manifest-path.ts';
import { chartStatsOf, MAX_CHART_BYTES, parseChartBytes } from '../scan/analyze.ts';
import { catalogChartsOf } from './chart-summaries.ts';

type Chart = BMSReleaseManifestV0['charts'][number];

const LEASE_MS = 40 * 60 * 1000;
const randomId = (now: number) => createUUIDv7(now, crypto.getRandomValues(new Uint8Array(UUID_V7_RANDOM_BYTES)));

/** Claims one legacy release per tick and retries interrupted work when its lease expires. */
export async function sweepCatalogMetadata(env: Env, now: number): Promise<void> {
  if (env.ARTIFACTS === undefined || (await readIntake(env.DB)).paused) return;
  const lease = now + LEASE_MS;
  const row = await env.DB.prepare(
    `update releases set catalog_metadata_due_at = ?2 where id = (
       select r.id from releases r join distributions d on d.id = r.distribution_id
       join publishers p on p.id = d.publisher_id
       where r.catalog_metadata_due_at <= ?1 and r.state = 'published' and r.held_at is null and p.status = 'active'
       order by (r.id = d.current_release_id) desc, r.catalog_metadata_due_at, r.id limit 1
     ) returning id`,
  )
    .bind(now, lease)
    .first<{ id: string }>();
  if (row === null) return;
  if (env.JOB_WORKFLOW === undefined) await backfillCatalogMetadata(env, row.id, lease, now);
  else await env.JOB_WORKFLOW.create({ params: { metadataOf: row.id, lease } });
}

/** Reads the original chart blob, which playable manifests retain even with archive downloads disabled. */
async function fillChart(bucket: R2Bucket, chart: Chart): Promise<Chart> {
  if (
    chart.bpm !== undefined &&
    chart.durationMs !== undefined &&
    chart.noteCount !== undefined &&
    chart.level !== undefined &&
    chart.difficulty !== undefined
  )
    return chart;
  if (chart.format === 'lrx') return chart;
  const object = await readBlob(bucket, blobKey(chart.sha256));
  if (object === null) throw new Error(`Chart ${chart.chartId} is missing from release storage.`);
  if (object.size > MAX_CHART_BYTES) {
    await object.body.cancel();
    return chart;
  }
  const bytes = new Uint8Array(await object.arrayBuffer());
  if ((await sha256HexAsync(bytes)) !== chart.sha256) throw new Error(`Chart ${chart.chartId} failed verification.`);
  const { chart: parsed } = parseChartBytes(chart.format, bytes);
  const { bpm, playLevel, difficulty } = parsed.metadata;
  const stats = chartStatsOf(parsed, chart.sourcePath);
  const selection = selectionStats({ bpm, ...(stats === undefined ? {} : { stats }) });
  const enriched = {
    ...(typeof playLevel === 'number' && Number.isFinite(playLevel) && playLevel >= 0 ? { level: playLevel } : {}),
    ...(difficulty !== undefined && Number.isFinite(difficulty) ? { difficulty } : {}),
    ...selection,
    ...chart,
  };
  return Object.keys(enriched).length > Object.keys(chart).length ? enriched : chart;
}

/** Fills catalog metadata and writes an immutable enriched manifest for the same release. */
export async function backfillCatalogMetadata(
  env: Env,
  releaseId: string,
  lease: number,
  now: number,
): Promise<string> {
  const bucket = env.ARTIFACTS;
  if (bucket === undefined) throw new Error('Storage is not configured.');
  const DB = env.DB;
  const row = await DB.prepare(
    `select r.manifest_key, r.catalog_charts_json
     from releases r join distributions d on d.id = r.distribution_id join publishers p on p.id = d.publisher_id
     where r.id = ?1 and r.catalog_metadata_due_at = ?2 and r.state = 'published' and r.held_at is null
       and p.status = 'active'`,
  )
    .bind(releaseId, lease)
    .first<{ manifest_key: string; catalog_charts_json: string | null }>();
  if (row === null) return 'skipped';
  const object = await bucket.get(row.manifest_key);
  if (object === null) throw new Error(`The manifest of ${releaseId} is missing.`);
  const original = await object.json<BMSReleaseManifestV0>();
  const playable = new Set(original.profiles.flatMap(({ chartIds }) => chartIds));
  const charts: Chart[] = [];
  for (const chart of original.charts) {
    charts.push(playable.has(chart.chartId) ? await fillChart(bucket, chart) : chart);
  }
  const refreshed = { ...original, charts };
  const summaries = JSON.stringify(catalogChartsOf(refreshed));
  const updated = charts.some((chart, index) => chart !== original.charts[index]);
  const digest = updated ? await writeRegeneratedManifest(bucket, refreshed) : null;

  await DB.batch([
    DB.prepare(
      `update releases set catalog_charts_json = ?3, metadata_manifest_digest = ?4, catalog_metadata_due_at = null
       where id = ?1 and catalog_metadata_due_at = ?2 and state = 'published' and held_at is null`,
    ).bind(releaseId, lease, summaries, digest),
    DB.prepare(
      `insert into outbox (id, event_type, payload_json, status, attempts, next_attempt_at, created_at)
       select ?1, 'release.catalog-metadata-refreshed', ?2, 'pending', 0, ?3, ?3 where changes() > 0 and ?4 = 1`,
    ).bind(randomId(now), JSON.stringify({ releaseId }), now, Number(updated || summaries !== row.catalog_charts_json)),
  ]);
  return 'refreshed';
}

async function writeRegeneratedManifest(bucket: R2Bucket, manifest: BMSReleaseManifestV0): Promise<string> {
  const validation = validateBMSReleaseManifest(manifest);
  if (!validation.ok) {
    throw new Error(`Regenerated manifest of ${manifest.releaseId} is invalid: ${JSON.stringify(validation.issues)}`);
  }
  const digest = computeManifestDigest(manifest);
  await bucket.put(releaseManifestKey(manifest.releaseId, digest), JSON.stringify(manifest), {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
    onlyIf: { etagDoesNotMatch: '*' },
  });
  return digest;
}
