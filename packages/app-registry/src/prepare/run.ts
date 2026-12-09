import { createUUIDv7, UUID_V7_RANDOM_BYTES, type Rights } from '@be-music/registry-schema';
import type { DraftConfig } from '../drafts/drafts.ts';
import { missingRightsUses, type RightsUse } from '../drafts/rights-model.ts';
import {
  failJobAttempt,
  leaseKeeper,
  PermanentJobError,
  startJobOnDraft,
  systemAudit,
  type ClaimedJob,
  type JobOutcome,
  type JobRunner,
} from '../jobs/runner.ts';
import { progressReporter, type ProgressReporter } from '../jobs/progress.ts';
import type { ScanReport } from '../scan/analyze.ts';
import { storeOriginalArchive } from './archive-run.ts';
import { BEMUSE_SONG_URL, exportBemuse, type BemuseExportResult } from './bemuse-run.ts';
import { sha256HexAsync } from '@be-music/shared-utils/hash';
import {
  buildManifest,
  BUNDLE_MEDIA_TYPE,
  bundleId,
  ManifestProblem,
  planBundles,
  trackDefaults,
  type ManifestInput,
  type PreparedBundle,
  type ProfilePlan,
} from './manifest.ts';
import { convertWebAssets, planWebProfiles } from './web-profiles.ts';
import { convertWebVideos } from './web-videos.ts';

/** The R2 key of a blob in the artifacts bucket: content-addressed, so a file stored once serves every release. */
export const blobKey = (sha256: string) => `blobs/${sha256}`;

/** The R2 key of a preparation's manifest. */
export const preparedManifestKey = (draftId: string, generation: number, jobId: string) =>
  `drafts/${draftId}/prepared/${generation}/${jobId}/manifest.json`;

/** What a preparation reports beside its manifest. */
export interface PrepareSummary {
  profiles: string[];
  charts: number;
  blobs: number;
  bytes: number;
  /** The bundles the profile's small assets were gathered into (section 4.5); absent from an older preparation. */
  bundles?: number;
  /** The assets converted for the web (section 5.3); absent when nothing may be, or could be, converted. */
  converted?: {
    sounds: number;
    images: number;
    /** Absent from a preparation made before videos were converted. */
    videos?: number;
    kept: number;
    sourceBytes: number;
    convertedBytes: number;
  };
  excludedCharts: { path: string; reason: string }[];
  /** The ZIP of the original files, when they may be downloaded. */
  originalArchive?: { bytes: number };
  /** The Bemuse export, when the rights ask for Bemuse delivery (docs/registry-spec.md section 6). */
  bemuse?: {
    charts: number;
    chunks: number;
    bytes: number;
    excludedCharts: { path: string; reason: string }[];
    skipped?: string;
  };
}

interface FixedLengthStreamConstructor {
  new (length: number): { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> };
}

/** A staged object's body for R2, which needs its length up front (as an upload part's, `partBody`). */
async function sizedBody(object: R2ObjectBody): Promise<ReadableStream<Uint8Array> | Uint8Array> {
  const FixedLengthStream = (globalThis as { FixedLengthStream?: FixedLengthStreamConstructor }).FixedLengthStream;
  if (FixedLengthStream === undefined) return new Uint8Array(await object.arrayBuffer());
  const fixed = new FixedLengthStream(object.size);
  void object.body.pipeTo(fixed.writable).catch(() => undefined);
  return fixed.readable;
}

/**
 * Stores every file the scan read in the artifacts bucket under its SHA-256, from staging: the inventory of the
 * scan's generation, which settings edits since then kept. R2 checks the
 * SHA-256 on the way in, so a blob never holds other bytes than its name says; one already stored is kept.
 */
async function storeBlobs(
  runner: JobRunner,
  job: ClaimedJob,
  report: ScanReport,
  progress: ProgressReporter,
): Promise<void> {
  const { STAGING, ARTIFACTS, DB } = runner.env;
  if (STAGING === undefined || ARTIFACTS === undefined) throw new Error('Storage is not configured.');
  const rows = await DB.prepare(
    `select i.path as path, s.r2_key as r2_key from upload_inventory i join upload_sessions s on s.id = i.session_id
     where i.draft_id = ? and i.generation = ?`,
  )
    .bind(job.draft_id, report.generation)
    .all<{ path: string; r2_key: string }>();
  const keys = new Map(rows.results.map((row) => [row.path, row.r2_key]));
  const keepLease = leaseKeeper(runner, job);
  for (const [index, file] of report.files.entries()) {
    await keepLease();
    await progress('store', index, report.files.length);
    if ((await ARTIFACTS.head(blobKey(file.sha256))) !== null) continue;
    const key = keys.get(file.path);
    const object = key === undefined ? null : await STAGING.get(key);
    if (object === null) throw new Error(`The uploaded file ${file.path} is missing from staging.`);
    await ARTIFACTS.put(blobKey(file.sha256), await sizedBody(object), {
      sha256: file.sha256,
      httpMetadata: { contentType: 'application/octet-stream' },
    });
  }
}

/**
 * Stores the bundles of a profile's small assets (docs/registry-spec.md section 4.5): each is the files' bytes one
 * after another, under its own SHA-256 like any blob, so a preparation that makes the same bundle again keeps it.
 * `onBundle` is called before each bundle is made.
 */
async function storeBundles(
  runner: JobRunner,
  job: ClaimedJob,
  assets: readonly { sha256: string; size: number }[],
  onBundle: () => Promise<void>,
): Promise<PreparedBundle[]> {
  const { ARTIFACTS } = runner.env;
  if (ARTIFACTS === undefined) throw new Error('Storage is not configured.');
  const keepLease = leaseKeeper(runner, job);
  const bundles: PreparedBundle[] = [];
  for (const files of planBundles(assets)) {
    await onBundle();
    const bytes = new Uint8Array(files.reduce((total, file) => total + file.size, 0));
    const offsets = new Map<string, number>();
    let offset = 0;
    for (const file of files) {
      await keepLease();
      const object = await ARTIFACTS.get(blobKey(file.sha256));
      const body = object === null ? undefined : new Uint8Array(await object.arrayBuffer());
      if (body?.length !== file.size) throw new Error(`The blob ${file.sha256} is missing or has another size.`);
      bytes.set(body, offset);
      offsets.set(file.sha256, offset);
      offset += file.size;
    }
    const sha256 = await sha256HexAsync(bytes);
    if ((await ARTIFACTS.head(blobKey(sha256))) === null) {
      await ARTIFACTS.put(blobKey(sha256), bytes, { sha256, httpMetadata: { contentType: BUNDLE_MEDIA_TYPE } });
    }
    bundles.push({ id: bundleId(bundles.length), sha256, size: bytes.length, offsets });
  }
  return bundles;
}

interface DraftContext {
  config: DraftConfig;
  publisher: { id: string; kind: 'artist' | 'team'; name: string };
  distributionId: string | null;
  declarationUses: Record<RightsUse, boolean> | null;
  reportKey: string | null;
}

async function loadDraftContext(runner: JobRunner, job: ClaimedJob): Promise<DraftContext> {
  const { DB } = runner.env;
  const draft = await DB.prepare(
    `select d.config_json as config, d.distribution_id as distribution_id, p.id as publisher_id, p.kind as kind,
            p.display_name as name,
            (select uses_json from rights_declarations r where r.draft_id = d.id
              order by r.declared_at desc, r.id desc limit 1) as uses,
            (select case when j.state = 'succeeded' then j.report_key end from jobs j
              where j.draft_id = d.id and j.kind = 'scan' order by j.created_at desc, j.id desc limit 1) as report_key
     from drafts d join publishers p on p.id = d.publisher_id where d.id = ?`,
  )
    .bind(job.draft_id)
    .first<{
      config: string;
      distribution_id: string | null;
      publisher_id: string;
      kind: 'artist' | 'team';
      name: string;
      uses: string | null;
      report_key: string | null;
    }>();
  if (draft === null) throw new PermanentJobError('The draft is gone.');
  return {
    config: JSON.parse(draft.config) as DraftConfig,
    publisher: { id: draft.publisher_id, kind: draft.kind, name: draft.name },
    distributionId: draft.distribution_id,
    declarationUses: draft.uses === null ? null : (JSON.parse(draft.uses) as Record<RightsUse, boolean>),
    reportKey: draft.report_key,
  };
}

/** The issuer a manifest names: the Registry's public origin, or a placeholder where it has no HTTPS one (local). */
export function issuerOf(publicOrigin: string | undefined): string {
  return publicOrigin?.startsWith('https://') ? new URL(publicOrigin).origin : 'https://registry.localhost';
}

/**
 * Prepares a scanned draft for publishing (docs/registry-spec.md sections 4 and 5): stores its files as blobs,
 * writes the manifest of the release it would become, and moves the draft to READY. The rights its settings ask for
 * must all be declared; a draft that cannot make a valid manifest fails at once, without retries.
 */
export async function runPrepareJob(runner: JobRunner, job: ClaimedJob): Promise<JobOutcome> {
  if (!(await startJobOnDraft(runner, job, ['PREPARING', 'FAILED', 'CANCELLED']))) return 'superseded';
  const random = () => createUUIDv7(runner.now(), runner.randomBytes(UUID_V7_RANDOM_BYTES));
  let summary: PrepareSummary;
  let key: string;
  try {
    const context = await loadDraftContext(runner, job);
    if (context.reportKey === null) throw new PermanentJobError('The draft has no scan of its current files.');
    const reportObject = await runner.env.STAGING?.get(context.reportKey);
    if (reportObject === null || reportObject === undefined) throw new Error('The scan report is missing.');
    const report = (await reportObject.json()) as ScanReport;
    const rights: Rights = {
      ...context.config.rights,
      webPlayback: context.config.rights?.webPlayback ?? false,
      originalDownload: context.config.rights?.originalDownload ?? false,
      derivatives: context.config.rights?.derivatives ?? false,
      bemuseDistribution: context.config.rights?.bemuseDistribution ?? false,
    };
    if (context.declarationUses === null) throw new PermanentJobError('Declare the rights before preparing.');
    const missing = missingRightsUses({ uses: context.declarationUses }, rights);
    if (missing.length > 0) throw new PermanentJobError(`Declare these uses first: ${missing.join(', ')}.`);
    const defaults = trackDefaults(report);
    const track = context.config.track ?? {};
    const genre = track.genre ?? defaults.genre;
    const trackNames = {
      title: track.title ?? defaults.title,
      artist: track.artist ?? defaults.artist,
      ...(genre ? { genre } : {}),
    };
    const manifestInput: ManifestInput = {
      issuer: issuerOf(runner.env.PUBLIC_ORIGIN),
      distributionId: context.distributionId ?? random(),
      trackId: random(),
      releaseId: random(),
      revision: 1,
      publishedAt: new Date(runner.now()).toISOString(),
      publisher: context.publisher,
      track: trackNames,
      rights,
      report,
      chartIds: new Map(report.charts.map((chart) => [chart.path, random()])),
    };
    // Built once before any file is stored, so a draft that cannot make a valid manifest fails at once.
    let prepared = buildManifest(manifestInput);
    const progress = progressReporter(runner, job);
    await storeBlobs(runner, job, report, progress);
    const assetPaths = prepared.manifest.profiles.flatMap((profile) => profile.assets.map((a) => a.sourcePath));
    const web = await convertWebAssets(runner, job, { report, assetPaths, rights, blobKey, progress });
    const webVideos = await convertWebVideos(runner, job, { report, assetPaths, rights, blobKey, progress });
    const plans = planWebProfiles(rights, web, webVideos?.videos);
    prepared = buildManifest({ ...manifestInput, profiles: plans });
    // Each profile bundles the files it delivers, converted or not; a bundle two profiles share is stored once.
    const standalone = prepared.manifest.profiles.map((profile) => profile.assets.flatMap((a) => a.blob ?? []));
    const bundleTotal = standalone.reduce((total, assets) => total + planBundles(assets).length, 0);
    let bundlesMade = 0;
    const onBundle = async () => {
      await progress('bundle', bundlesMade, bundleTotal);
      bundlesMade += 1;
    };
    const bundledPlans: ProfilePlan[] = [];
    for (const [index, plan] of plans.entries()) {
      bundledPlans.push({ ...plan, bundles: await storeBundles(runner, job, standalone[index]!, onBundle) });
    }
    const bundles = bundledPlans.reduce((total, plan) => total + (plan.bundles?.length ?? 0), 0);
    // The originals' ZIP, from the blobs stored above (docs/registry-spec.md section 4.4).
    const originalArchive = rights.originalDownload
      ? await storeOriginalArchive(runner, job, { report, blobKey, progress })
      : undefined;
    const bundled = {
      ...manifestInput,
      profiles: bundledPlans,
      ...(originalArchive === undefined ? {} : { originalArchive }),
    };
    prepared = buildManifest(bundled);
    const bemuse: BemuseExportResult | undefined = await exportBemuse(runner, job, {
      report,
      chartIds: manifestInput.chartIds,
      rights,
      track: trackNames,
      blobKey,
      progress,
    });
    if (bemuse !== undefined && bemuse.chartIds.length > 0) {
      prepared = buildManifest({
        ...bundled,
        bemuse: { manifestURL: BEMUSE_SONG_URL, chartIds: bemuse.chartIds },
      });
    }
    await progress('manifest', 0, 1);
    key = preparedManifestKey(job.draft_id, job.generation, job.id);
    await runner.env.ARTIFACTS!.put(key, JSON.stringify(prepared.manifest), {
      httpMetadata: { contentType: 'application/json; charset=utf-8' },
    });
    summary = {
      profiles: prepared.manifest.profiles.map((profile) => profile.id),
      charts: prepared.manifest.charts.length,
      blobs: report.files.length,
      bytes: report.summary.bytes,
      bundles,
      ...(web === undefined && webVideos === undefined
        ? {}
        : {
            converted: {
              sounds: web?.sounds.size ?? 0,
              images: web?.images.size ?? 0,
              videos: webVideos?.videos.size ?? 0,
              kept: (web?.kept ?? 0) + (webVideos?.kept ?? 0),
              sourceBytes: (web?.sourceBytes ?? 0) + (webVideos?.sourceBytes ?? 0),
              convertedBytes: (web?.convertedBytes ?? 0) + (webVideos?.convertedBytes ?? 0),
            },
          }),
      excludedCharts: prepared.excludedCharts,
      ...(originalArchive === undefined ? {} : { originalArchive: { bytes: originalArchive.size } }),
      ...(bemuse === undefined
        ? {}
        : {
            bemuse: {
              charts: bemuse.chartIds.length,
              chunks: bemuse.chunks,
              bytes: bemuse.bytes,
              excludedCharts: bemuse.excludedCharts,
              ...(bemuse.skipped === undefined ? {} : { skipped: bemuse.skipped }),
            },
          }),
    };
  } catch (error) {
    const failure = error instanceof ManifestProblem ? new PermanentJobError(error.message, error.issues) : error;
    return failJobAttempt(runner, job, failure);
  }
  const finished = runner.now();
  const { DB } = runner.env;
  await DB.batch([
    DB.prepare(
      `update jobs set state = 'succeeded', report_key = ?2, progress_json = ?3, lease_until = null, updated_at = ?4
       where id = ?1 and state = 'running' and attempts = ?5`,
    ).bind(job.id, key, JSON.stringify(summary), finished, job.attempts),
    DB.prepare(
      `update drafts set state = 'READY', updated_at = ?3
       where id = ?1 and generation = ?2 and state = 'PREPARING' and changes() > 0`,
    ).bind(job.draft_id, job.generation, finished),
    systemAudit(runner, job, 'draft.prepare.finish', { generation: job.generation, profiles: summary.profiles }),
  ]);
  return 'succeeded';
}
