import { loggableError } from '@be-music/service-auth-client/error-log';
import type { BMSReleaseManifestV0, Rights } from '@be-music/registry-schema';
import { outboxRecord } from '../catalogs/events.ts';
import { processOutbox } from '../catalogs/outbox.ts';
import type { RegistryData } from '../context.ts';
import { NextChange, runChange } from '../db/change.ts';
import { openDatabase } from '../db/client.ts';
import type { Row } from '../db/rows.ts';
import { latestRightsDeclaration } from '../drafts/rights-model.ts';
import { progressReporter, sequencedProgress } from '../jobs/progress.ts';
import {
  concurrencyLimit,
  failJobAttempt,
  leaseKeeper,
  PermanentJobError,
  R2_CONCURRENCY,
  systemAudit,
  type ClaimedJob,
  type JobOutcome,
  type JobRunner,
} from '../jobs/runner.ts';
import { storeOriginalArchive, type ArchiveSourceFile } from '../prepare/archive-run.ts';
import { bemuseExportPrefix, BEMUSE_SONG_URL, exportBemuse } from '../prepare/bemuse-run.ts';
import { storeCompactArchive } from '../prepare/compact-archive.ts';
import type { PrepareSummary } from '../prepare/run.ts';
import { storedBlobReader } from '../prepare/stored-blobs.ts';
import type { ScanReport } from '../scan/analyze.ts';
import { readScanReport } from '../scan/stored-report.ts';
import { blobKey } from '../storage/blob-key.ts';
import { blobSize } from '../storage/blob-read.ts';
import { runWithConcurrency } from '@be-music/shared-utils/core';
import {
  changeableUsesOf,
  downloadConversions,
  FILES_MISSING,
  ownBundles,
  permissionsManifest,
  type PermissionArtifacts,
} from './permissions-manifest.ts';
import { permissionsUpdate, readCurrentManifest, readPermittedRelease } from './permissions.ts';
import { contentOriginOf } from './publish.ts';

/** The scan of the files the Release was made from, while staging still has it. */
async function scanOf(runner: JobRunner, draftId: string): Promise<ScanReport | undefined> {
  const row = await runner.env.DB.prepare(
    `select report_key from jobs where draft_id = ? and kind = 'scan' and state = 'succeeded' and report_key is not null
     order by created_at desc, id desc limit 1`,
  )
    .bind(draftId)
    .first<Row<'jobs', 'report_key'>>();
  const object = row?.report_key == null ? null : await runner.env.STAGING?.get(row.report_key);
  return object == null ? undefined : readScanReport(object);
}

/** The files the publisher uploaded, as the manifest lists them: with their dates where the scan still tells them. */
function uploadedFiles(
  manifest: BMSReleaseManifestV0,
  report: ScanReport | undefined,
  borrowed: ReadonlySet<string>,
): ArchiveSourceFile[] {
  const scanned = new Map(report?.files.map((file) => [file.path, file]));
  return manifest.sourceFiles
    .filter(({ path }) => !borrowed.has(path))
    .map(({ path, size, sha256 }) => {
      const file = scanned.get(path);
      const modifiedAt = file?.sha256 === sha256 ? file.modifiedAt : undefined;
      return { path, size, sha256, ...(modifiedAt === undefined ? {} : { modifiedAt }) };
    });
}

/** Fails for good when a file is gone: trying again brings none back. */
async function requireFiles(bucket: R2Bucket, files: readonly ArchiveSourceFile[], keepLease: () => Promise<void>) {
  const unique = [...new Map(files.map((file) => [file.sha256, file])).values()];
  const missing: string[] = [];
  await runWithConcurrency(unique, R2_CONCURRENCY, async (file) => {
    await keepLease();
    if ((await blobSize(bucket, blobKey(file.sha256))) !== file.size) missing.push(file.path);
  });
  if (missing.length > 0) {
    throw new PermanentJobError(`The Registry does not have ${missing.length} of the files.`, [
      FILES_MISSING,
      ...missing.sort(),
    ]);
  }
}

/** Makes the ZIPs and the Bemuse export that the uses in `allow` need, from the files the Release was made from. */
async function makeArtifacts(
  runner: JobRunner,
  job: ClaimedJob,
  manifest: BMSReleaseManifestV0,
  allow: { originalDownload: boolean; bemuseDistribution: boolean },
) {
  const bucket = runner.env.ARTIFACTS;
  if (bucket === undefined) throw new Error('Storage is not configured.');
  const report = await scanOf(runner, job.draft_id);
  const addOn = await runner.env.DB.prepare('select 1 from drafts where id = ? and add_on_release_id is not null')
    .bind(job.draft_id)
    .first();
  // Only the scan tells which files an add-on borrows from the main BMS, which its ZIP must not hold.
  if (addOn !== null && report === undefined)
    throw new PermanentJobError('The scan of the add-on is gone.', [FILES_MISSING]);
  const borrowed = new Set(Object.keys(report?.inherited?.assets ?? {}));
  const files = uploadedFiles(manifest, report, borrowed);
  await requireFiles(bucket, files, leaseKeeper(runner, job));
  const stages = sequencedProgress(progressReporter(runner, job), ['archive', 'bemuse']);
  const converted = downloadConversions(manifest);
  const stored = storedBlobReader({ bucket, blobKey, r2: concurrencyLimit(R2_CONCURRENCY) });
  stored.add(ownBundles(manifest));
  const made: PermissionArtifacts = {};
  if (allow.originalDownload) {
    made.originalArchive = await storeOriginalArchive(runner, job, {
      report: { files },
      blobKey,
      progress: stages.report,
      stored,
    });
    if (manifest.rights.derivatives && converted.size > 0) {
      const compactArchive = await storeCompactArchive(runner, job, {
        sourceFiles: files,
        converted,
        blobKey,
        progress: stages.report,
        stored,
      });
      if (compactArchive !== undefined) made.compactArchive = compactArchive;
    }
  }
  stages.finish('archive');
  let bemuse: PrepareSummary['bemuse'];
  if (allow.bemuseDistribution) {
    const result = (await exportBemuse(runner, job, {
      report: {
        files,
        charts: manifest.charts.map(({ sourcePath, format, md5, sha256 }) => ({
          path: sourcePath,
          format,
          md5,
          sha256,
        })),
      },
      chartIds: new Map(manifest.charts.map((chart) => [chart.sourcePath, chart.chartId])),
      rights: { ...manifest.rights, bemuseDistribution: true },
      track: {
        title: manifest.track.title,
        artist: manifest.track.artist,
        ...(manifest.track.genre === undefined ? {} : { genre: manifest.track.genre }),
      },
      blobKey,
      progress: stages.report,
      vorbisSounds: new Map([...converted].filter(([, file]) => file.mediaType === 'audio/ogg')),
    }))!;
    const { chartIds, ...summary } = result;
    bemuse = { ...summary, charts: chartIds.length };
    if (chartIds.length > 0) made.bemuse = { manifestURL: BEMUSE_SONG_URL, chartIds };
  }
  stored.clear();
  return { made, borrowed, bemuse };
}

/**
 * Prepares what a published Release needs for the uses its publisher allowed after publication, and has the Release
 * allow them once everything is stored (`changeReleasePermissions`). Until then, and when it fails, the Release is
 * served as it was. It allows what the latest declaration says, which a later change replaces together with the job.
 */
export async function runPermissionsJob(runner: JobRunner, job: ClaimedJob): Promise<JobOutcome> {
  const { env } = runner;
  const data = { db: openDatabase(env.DB), deps: runner, requestId: job.id };
  const c: RegistryData = { env, get: (key) => data[key] };
  try {
    const release = await readPermittedRelease(env.DB, { draftId: job.draft_id });
    const declaration = await latestRightsDeclaration(c, job.draft_id);
    if (release === null || release.state !== 'published' || declaration === null) return await supersede(runner, job);
    const manifest = await readCurrentManifest(env.ARTIFACTS!, release);
    const current = changeableUsesOf(JSON.parse(release.rights_json) as Rights);
    const allow = {
      originalDownload: declaration.uses.originalDownload && !current.originalDownload,
      bemuseDistribution: declaration.uses.bemuseDistribution && !current.bemuseDistribution,
    };
    const { made, borrowed, bemuse } = await makeArtifacts(runner, job, manifest, allow);
    const uses = {
      originalDownload: current.originalDownload || allow.originalDownload,
      bemuseDistribution: current.bemuseDistribution || allow.bemuseDistribution,
    };
    const update = await permissionsUpdate(
      c,
      release,
      permissionsManifest(manifest, uses, { contentOrigin: contentOriginOf(env), made, borrowed }),
      made.bemuse === undefined ? release.bemuse_prefix : bemuseExportPrefix(job.draft_id, job.generation, job.id),
      {
        sql: `and exists (select 1 from jobs where id = ?8 and state = 'running' and attempts = ?9)`,
        params: [job.id, job.attempts],
      },
    );
    const applied = await runChange(env.DB, {
      change: update.change,
      records: [
        outboxRecord(c, 'release.permissions-changed', { releaseId: release.id }),
        systemAudit(runner, job, 'release.permissions.apply', {
          releaseId: release.id,
          declarationId: declaration.id,
          from: current,
          to: uses,
        }),
      ],
      next: new NextChange(
        env.DB,
        `update jobs set state = 'succeeded', lease_until = null, updated_at = ?2, progress_json = ?3 where id = ?1`,
        [job.id, runner.now(), JSON.stringify(bemuse === undefined ? {} : { bemuse })],
      ),
      after: update.after,
    });
    if (!applied) throw new Error('The release changed while its permissions were prepared.');
  } catch (error) {
    return failJobAttempt(runner, job, error);
  }
  // The catalogs follow at once; the Cron delivers what fails here.
  await processOutbox({ env, now: runner.now }).catch((error: unknown) =>
    console.error('outbox', loggableError(error)),
  );
  return 'succeeded';
}

/** Ends the job of a Release taken down meanwhile. */
async function supersede(runner: JobRunner, job: ClaimedJob): Promise<JobOutcome> {
  await runner.env.DB.prepare(
    `update jobs set state = 'cancelled', lease_until = null, updated_at = ?2, progress_json = '{"reason":"superseded"}'
     where id = ?1 and state = 'running' and attempts = ?3`,
  )
    .bind(job.id, runner.now(), job.attempts)
    .run();
  return 'superseded';
}
