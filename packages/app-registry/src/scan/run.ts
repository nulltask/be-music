import { readBlob, type BlobBody } from '../storage/blob-read.ts';
import type { BMSReleaseManifestV0 } from '@be-music/registry-schema';
import { addOnBaseForRelease } from '../drafts/add-ons.ts';
import { currentManifestKey } from '../releases/manifest-path.ts';
import { addOnAssetLookup } from './add-on-assets.ts';
import { runWithConcurrency } from '@be-music/shared-utils/core';
import { sha256HexAsync, sha256HexOfBytes } from '@be-music/shared-utils/hash';
import {
  failJobAttempt,
  PermanentJobError,
  leaseKeeper,
  R2_CONCURRENCY,
  startJobOnDraft,
  systemAudit,
  type ClaimedJob,
  type JobOutcome,
  type JobRunner,
} from '../jobs/runner.ts';
import { progressReporter, type ProgressReporter } from '../jobs/progress.ts';
import { NextChange, runChange } from '../db/change.ts';
import { registrationNoticeOf } from '../notifications/notices.ts';
import type { Cell, Row } from '../db/rows.ts';
import { blobKey } from '../storage/blob-key.ts';
import type { StoredDraftConfig } from '../drafts/drafts.ts';
import { queuePrepareAfterScan } from '../prepare/auto.ts';
import {
  analyzeDraftFiles,
  chartPathsForContainer,
  chartPathsToRead,
  type ChartAnalysis,
  type ScanFileInput,
  type ScanReport,
} from './analyze.ts';
import type { LargeChartRequest } from './large-chart.ts';
import { fillTrackInformation, inferTrackInformation } from './infer.ts';

/** The R2 key of a scan job's report. */
export const scanReportKey = (draftId: string, generation: number, jobId: string) =>
  `drafts/${draftId}/scans/${generation}/${jobId}.json`;

/** SHA-256 of an R2 object, streamed through `crypto.DigestStream` in Workers, read whole elsewhere (tests). */
async function sha256OfObject(object: BlobBody): Promise<string> {
  const DigestStream = (
    crypto as {
      DigestStream?: new (algorithm: string) => WritableStream<Uint8Array> & { digest: Promise<ArrayBuffer> };
    }
  ).DigestStream;
  if (DigestStream === undefined) return sha256HexOfBytes(new Uint8Array(await object.arrayBuffer()));
  const stream = new DigestStream('SHA-256');
  await object.body.pipeTo(stream);
  return [...new Uint8Array(await stream.digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Reads a generation's files from staging: every file's SHA-256 (the server's, §5.1), and the bytes of the charts the
 * analysis reads, bounded so they fit in the Worker's memory together. A file of an upload bundle was hashed as it
 * arrived and is read only when it is a chart; so is a claimed file, from the blob the Registry held already. `R2_CONCURRENCY` files are read at once; the result keeps the
 * inventory's order.
 */
async function readInventory(runner: JobRunner, job: ClaimedJob, report: ProgressReporter) {
  const { draft_id: draftId, generation } = job;
  const staging = runner.env.STAGING;
  if (staging === undefined) throw new Error('Upload storage is not configured.');
  const artifacts = runner.env.ARTIFACTS;
  const rows = await runner.env.DB.prepare(
    `select i.path as path, s.r2_key as r2_key, s.expected_size as size, s.sha256 as sha256, s.source as source,
            s.modified_at as modified_at
     from upload_inventory i join upload_sessions s on s.id = i.session_id
     where i.draft_id = ? and i.generation = ? order by i.path`,
  )
    .bind(draftId, generation)
    .all<
      Row<'upload_inventory', 'path'> &
        Row<'upload_sessions', 'r2_key' | 'sha256' | 'source' | 'modified_at'> & {
          size: Cell<'upload_sessions', 'expected_size'>;
        }
    >();
  const files: ScanFileInput[] = Array.from({ length: rows.results.length });
  const chartBytes = new Map<string, Uint8Array>();
  const readable = chartPathsToRead(rows.results);
  const keepLease = leaseKeeper(runner, job);
  let read = 0;
  await runWithConcurrency(rows.results, R2_CONCURRENCY, async (row, index) => {
    await keepLease();
    await report('read', read, rows.results.length);
    const dated = row.modified_at === null ? {} : { modifiedAt: row.modified_at };
    if (row.sha256 !== null && !readable.has(row.path)) {
      files[index] = { path: row.path, size: row.size, sha256: row.sha256, ...dated };
      read += 1;
      return;
    }
    // A claimed file's bytes are the blob of its SHA-256 (section 5.1); any other's are in staging.
    const claimed = row.source === 'blob' && row.sha256 !== null;
    const object = claimed
      ? artifacts && (await readBlob(artifacts, blobKey(row.sha256!)))
      : await staging.get(row.r2_key);
    if (object === null || object === undefined) {
      if (claimed) throw new PermanentJobError(`The Registry no longer holds ${row.path}; upload it again.`);
      throw new Error(`The uploaded file ${row.path} is missing from staging.`);
    }
    if (object.size !== row.size) {
      await object.body.cancel();
      throw new Error(`The uploaded file ${row.path} is ${object.size} bytes, not ${row.size}.`);
    }
    if (readable.has(row.path)) {
      const bytes = new Uint8Array(await object.arrayBuffer());
      chartBytes.set(row.path, bytes);
      // A chart of an upload bundle was hashed as it arrived; the analysis checks the bytes against that.
      files[index] = { path: row.path, size: row.size, sha256: row.sha256 ?? (await sha256HexAsync(bytes)), ...dated };
    } else {
      files[index] = { path: row.path, size: row.size, sha256: await sha256OfObject(object), ...dated };
    }
    read += 1;
  });
  const sources = new Map<string, LargeChartRequest['source']>();
  for (const path of chartPathsForContainer(rows.results, readable)) {
    const row = rows.results.find((candidate) => candidate.path === path)!;
    const claimed = row.source === 'blob' && row.sha256 !== null;
    sources.set(
      path,
      claimed ? { bucket: 'artifacts', key: blobKey(row.sha256!) } : { bucket: 'staging', key: row.r2_key },
    );
  }
  return { files, chartBytes, largeCharts: sources };
}

/**
 * Has the Container analyze the charts the Worker does not read itself, one at a time. Undefined where no Container is
 * bound: the scan then reports them as too large.
 */
async function analyzeLargeCharts(
  runner: JobRunner,
  job: ClaimedJob,
  input: {
    files: readonly ScanFileInput[];
    largeCharts: ReadonlyMap<string, LargeChartRequest['source']>;
    base?: BMSReleaseManifestV0;
  },
): Promise<Map<string, ChartAnalysis> | undefined> {
  const converter = runner.videoConverter;
  if (converter?.analyzeChart === undefined) return undefined;
  const analyzed = new Map<string, ChartAnalysis>();
  const keepLease = leaseKeeper(runner, job);
  const paths = input.files.map((file) => file.path);
  for (const [path, source] of input.largeCharts) {
    await keepLease();
    const { size, sha256 } = input.files.find((file) => file.path === path)!;
    const base = input.base === undefined ? {} : { base: { profiles: input.base.profiles } };
    analyzed.set(path, await converter.analyzeChart({ chart: { path, size, sha256 }, paths, source, ...base }));
  }
  return analyzed;
}

/** How many times the scan reads the settings again when they changed under its result. */
const SETTLE_ATTEMPTS = 4;

/**
 * Runs one claimed scan. The result lands in one batch whose draft update is guarded by the generation and the job
 * still running, so a cancelled or superseded job never moves the draft. The same update fills in the track
 * information the author left empty with what the charts agree on, guarded by the settings it read so an edit saved
 * during the scan is never overwritten, and a draft that scanned clean goes on to its preparation.
 */
export async function runScanJob(runner: JobRunner, job: ClaimedJob): Promise<JobOutcome> {
  const { DB } = runner.env;
  if (!(await startJobOnDraft(runner, job, ['UPLOADED', 'SCANNING', 'FAILED', 'CANCELLED']))) return 'superseded';
  let report: ScanReport;
  try {
    const progress = progressReporter(runner, job);
    const { files, chartBytes, largeCharts } = await readInventory(runner, job, progress);
    await progress('analyze', 0, 1);
    const draft = await DB.prepare('select add_on_release_id from drafts where id = ?')
      .bind(job.draft_id)
      .first<Row<'drafts', 'add_on_release_id'>>();
    const releaseId = draft?.add_on_release_id;
    const base = releaseId == null ? null : await addOnBaseForRelease(DB, releaseId);
    const object =
      base === null ? null : await runner.env.ARTIFACTS?.get(currentManifestKey({ ...base, id: base.release_id }));
    if (releaseId != null && object == null) throw new PermanentJobError('The main BMS is no longer available.');
    const baseManifest = object == null ? undefined : await object.json<BMSReleaseManifestV0>();
    const baseAssets = baseManifest === undefined ? undefined : addOnAssetLookup(baseManifest);
    const analyzed = await analyzeLargeCharts(runner, job, {
      files,
      largeCharts,
      ...(baseManifest === undefined ? {} : { base: baseManifest }),
    });
    report = analyzeDraftFiles({
      generation: job.generation,
      files,
      chartBytes,
      ...(analyzed === undefined ? {} : { analyzed }),
      baseAssets,
    });
  } catch (error) {
    return failJobAttempt(runner, job, error);
  }
  const key = scanReportKey(job.draft_id, job.generation, job.id);
  await runner.env.STAGING!.put(key, JSON.stringify(report), {
    httpMetadata: { contentType: 'application/json' },
  });
  const finished = runner.now();
  const nextState = report.summary.errors > 0 ? 'NEEDS_FIX' : 'SCANNED';
  // The author may save the settings while the scan runs, so the update only lands on the settings it read: when they
  // changed meanwhile it reads them again.
  let draft: Row<'drafts', 'config_json' | 'publisher_id'> | null = null;
  let config: StoredDraftConfig | undefined;
  for (let attempt = 0; config === undefined; attempt += 1) {
    draft = await DB.prepare(`select config_json, publisher_id from drafts where id = ?`)
      .bind(job.draft_id)
      .first<Row<'drafts', 'config_json' | 'publisher_id'>>();
    if (draft === null) return 'superseded';
    // The author accepted the missing sounds of the scan before this one.
    const { missingSoundsAccepted: _accepted, ...saved } = JSON.parse(draft.config_json) as StoredDraftConfig;
    const track = fillTrackInformation(saved.track, inferTrackInformation(report.charts));
    const next: StoredDraftConfig = track === undefined ? saved : { ...saved, track };
    const scanned = { id: job.draft_id, generation: job.generation };
    const notice =
      nextState === 'NEEDS_FIX' ? await registrationNoticeOf(DB, scanned, 'needs-fix', finished) : undefined;
    const moved = await runChange(DB, {
      change: DB.prepare(
        `update drafts set state = ?3, config_json = ?5, updated_at = ?4
         where id = ?1 and generation = ?2 and state = 'SCANNING' and config_json = ?6
           and exists (select 1 from jobs where id = ?7 and state = 'running' and attempts = ?8)`,
      ).bind(
        job.draft_id,
        job.generation,
        nextState,
        finished,
        JSON.stringify(next),
        draft.config_json,
        job.id,
        job.attempts,
      ),
      next: new NextChange(
        DB,
        `update jobs set state = 'succeeded', report_key = ?2, progress_json = ?3, lease_until = null, updated_at = ?4
         where id = ?1 and state = 'running' and attempts = ?5`,
        [job.id, key, JSON.stringify(report.summary), finished, job.attempts],
        {
          records: [
            systemAudit(runner, job, 'draft.scan.finish', {
              generation: job.generation,
              state: nextState,
              ...report.summary,
              ...(track === undefined
                ? {}
                : { filled: Object.keys(track).filter((name) => !(name in (saved.track ?? {}))) }),
            }),
          ],
          notice,
        },
      ),
    });
    if (moved) {
      config = next;
      break;
    }
    const current = await DB.prepare(
      `select 1 from drafts d join jobs j on j.id = ?3
       where d.id = ?1 and d.generation = ?2 and d.state = 'SCANNING' and j.state = 'running' and j.attempts = ?4`,
    )
      .bind(job.draft_id, job.generation, job.id, job.attempts)
      .first();
    // Cancelled or superseded; or the settings keep changing, and the lease runs out for another attempt.
    if (current === null || attempt >= SETTLE_ATTEMPTS) return 'superseded';
  }
  if (nextState === 'SCANNED') {
    const prepareId = await queuePrepareAfterScan(runner, job, draft!.publisher_id, config);
    // Started now where the runner can; a start that fails leaves the job queued for the sweep.
    if (prepareId !== undefined) await runner.startJob?.(prepareId).catch(() => undefined);
  }
  return 'succeeded';
}
