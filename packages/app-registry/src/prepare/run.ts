import { readBlob } from '../storage/blob-read.ts';
import { BundleAssembly, type AssembledBundle } from './bundle-assembly.ts';
import { bundleMembers } from './bundle-members.ts';
import { addOnBaseForRelease } from '../drafts/add-ons.ts';
import { createUUIDv7, UUID_V7_RANDOM_BYTES, type Rights } from '@be-music/registry-schema';
import type { StoredDraftConfig } from '../drafts/drafts.ts';
import { missingRightsUses, type RightsUse } from '../drafts/rights-model.ts';
import {
  concurrencyLimit,
  failJobAttempt,
  leaseKeeper,
  PermanentJobError,
  R2_CONCURRENCY,
  startJobOnDraft,
  systemAudit,
  type ClaimedJob,
  type JobOutcome,
  type JobRunner,
} from '../jobs/runner.ts';
import { progressReporter, sequencedProgress, type ProgressReporter } from '../jobs/progress.ts';
import type { ScanReport } from '../scan/analyze.ts';
import { readScanReport } from '../scan/stored-report.ts';
import { NextChange, runChange } from '../db/change.ts';
import { registrationNoticeOf } from '../notifications/notices.ts';
import type { Cell, Row } from '../db/rows.ts';
import { crc32OfStream, storeOriginalArchive } from './archive-run.ts';
import { storeCompactArchive } from './compact-archive.ts';
import { crc32Update } from './original-archive.ts';
import type { BemuseExclusion } from './bemuse-export.ts';
import { BEMUSE_SONG_URL, exportBemuse, type BemuseExportResult, type BemuseSkip } from './bemuse-run.ts';
import { runWithConcurrency } from '@be-music/shared-utils/core';
import { sha256HexAsync } from '@be-music/shared-utils/hash';
import {
  buildManifest,
  BUNDLE_FILE_MAX_BYTES,
  BUNDLE_MEDIA_TYPE,
  bundleId,
  ManifestProblem,
  planBundles,
  planBundlesBeforeReplaced,
  trackDefaults,
  type ManifestInput,
  type PreparedBundle,
  type ProfilePlan,
} from './manifest.ts';
import {
  BROWSER_PROFILE_ID,
  hasWebRecipe,
  planWebProfiles,
  startWebConversions,
  type WebConversionRun,
  type WebConversions,
} from './web-profiles.ts';
import { OPEN_BUNDLES, runOpenGroups } from './open-groups.ts';
import { releaseStaging } from './release-staging.ts';
import { RELAY_FILE_MAX_BYTES, RELAY_FILES_IN_FLIGHT } from '../storage/relay.ts';
import { convertWebVideos, isBGAVideoSource, type WebVideoConversions } from './web-videos.ts';
import { convertWebSoundFonts, soundFontSources, type WebSoundFontConversions } from './web-sound-fonts.ts';
import { generateReleasePreview } from './release-preview.ts';
import { byteBudget, CONVERSION_BYTES_IN_FLIGHT, CONVERSIONS_IN_FLIGHT } from '../convert/converter.ts';
import { storedBlobReader, type StoredBlobReader } from './stored-blobs.ts';
import { blobKey } from '../storage/blob-key.ts';

export { blobKey };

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
    /** Absent from a preparation made before SoundFonts were compressed. */
    soundFonts?: number;
    kept: number;
    sourceBytes: number;
    convertedBytes: number;
  };
  excludedCharts: { path: string; reason: string }[];
  /** The ZIP of the original files, when they may be downloaded. */
  originalArchive?: { bytes: number };
  compactArchive?: { bytes: number };
  /** The preview made for charts that name none (section 5.3.4). */
  preview?: { bytes: number };
  /** The Bemuse export, when the rights ask for Bemuse delivery (docs/registry-spec.md section 6). */
  bemuse?: {
    charts: number;
    chunks: number;
    bytes: number;
    excludedCharts: { path: string; reason: BemuseExclusion }[];
    skipped?: BemuseSkip;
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
 * Copies a staged object to `key` as `sizedBody` does and returns the CRC-32 of its bytes, read from the same stream,
 * for the originals' ZIP.
 */
async function copyWithCRC32(
  object: R2ObjectBody,
  put: (body: ReadableStream<Uint8Array> | Uint8Array) => Promise<unknown>,
): Promise<number> {
  const FixedLengthStream = (globalThis as { FixedLengthStream?: FixedLengthStreamConstructor }).FixedLengthStream;
  if (FixedLengthStream === undefined) {
    const bytes = new Uint8Array(await object.arrayBuffer());
    await put(bytes);
    return crc32Update(0, bytes);
  }
  // Not `tee()`: the CRC side reads ahead of the slower upload, and Workers fail a tee whose other branch has buffered
  // too much (`ReadableStream.tee() buffer limit exceeded`, seen on the preview with large files). Each piece is
  // counted as it passes to R2, so the read keeps the upload's pace.
  let crc = 0;
  const counted = object.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(piece, controller) {
        crc = crc32Update(crc, piece);
        controller.enqueue(piece);
      },
    }),
  );
  const fixed = new FixedLengthStream(object.size);
  void counted.pipeTo(fixed.writable).catch(() => undefined);
  await put(fixed.readable);
  return crc;
}

/** Small files a bundle delivers are kept in memory up to this many bytes, so the bundles read only the rest. */
export const BUNDLE_CACHE_BYTES = 32 * 1024 * 1024;

/**
 * Stores every file the scan read in the artifacts bucket under its SHA-256, from staging, and converts the ones the
 * web recipes take from the bytes it read (docs/registry-spec.md section 5.4): the inventory of the scan's generation,
 * which settings edits since then kept. R2 checks the SHA-256 on the way in, so a blob never holds other bytes than
 * its name says. Each file is read once: `CONVERSIONS_IN_FLIGHT` files to convert, of `CONVERSION_BYTES_IN_FLIGHT`
 * together, and `R2_CONCURRENCY` others are in flight at once, every R2 call going through `r2`, and a SHA-256 two paths share is stored once. The videos go
 * first, and `onVideosStored` is called once they are, so their conversion runs beside the rest.
 * A claimed file (section 5.1) is the blob already: it is read from there when its bytes are needed and never stored.
 *
 * The originals of `groups` (`planBundles` of the original assets) are read in that order and each group is stored as
 * a bundle once its last file was read; the bundles are returned by `bundleKey`, for the profiles that deliver the
 * same files to take as they are. Other small files and the results are kept in `cache` for the bundles, up to
 * `BUNDLE_CACHE_BYTES`.
 */
async function storeAndConvert(
  runner: JobRunner,
  job: ClaimedJob,
  input: {
    report: ScanReport;
    web: WebConversionRun | undefined;
    destination: (sha256: string, size: number) => string;
    r2: <T>(task: () => Promise<T>) => Promise<T>;
    cache: Map<string, Uint8Array>;
    progress: ProgressReporter;
    groups: readonly (readonly { sha256: string; size: number }[])[];
    /** Files the video Container reads from storage beside the videos: the SoundFonts it compresses. */
    containerSources?: ReadonlySet<string>;
    onVideosStored: () => void;
    /** Filled with each file's CRC-32 by SHA-256 as it is stored, when the originals' ZIP is made. */
    crc32s?: Map<string, number>;
  },
): Promise<Map<string, StoredBundle>> {
  const { STAGING, ARTIFACTS, DB } = runner.env;
  if (STAGING === undefined || ARTIFACTS === undefined) throw new Error('Storage is not configured.');
  const { report, web, r2, cache, progress } = input;
  const relay = runner.relay;
  // Files that are neither converted nor bundled wait only for R2: six at once, or as many as the relays take.
  const others = relay === undefined ? R2_CONCURRENCY : RELAY_FILES_IN_FLIGHT;
  const rows = await DB.prepare(
    `select i.path as path, s.r2_key as r2_key, s.source as source
     from upload_inventory i join upload_sessions s on s.id = i.session_id
     where i.draft_id = ? and i.generation = ?`,
  )
    .bind(job.draft_id, report.generation)
    .all<Row<'upload_inventory', 'path'> & Row<'upload_sessions', 'r2_key' | 'source'>>();
  const keys = new Map(rows.results.map((row) => [row.path, row.r2_key]));
  // A claimed file is the blob already (section 5.1): nothing of it is in staging, and nothing is stored again.
  const claimed = new Set(rows.results.filter((row) => row.source === 'blob').map((row) => row.path));
  const keepLease = leaseKeeper(runner, job);
  const unique = [...new Map(report.files.map((file) => [file.sha256, file])).values()];
  const stage = web !== undefined && web.total > 0 ? 'convert' : 'store';
  let cached = 0;
  const keep = (sha256: string, bytes: Uint8Array) => {
    if (bytes.length > BUNDLE_FILE_MAX_BYTES || cache.has(sha256) || cached + bytes.length > BUNDLE_CACHE_BYTES) return;
    cache.set(sha256, bytes);
    cached += bytes.length;
  };
  const bundles = new Map<string, StoredBundle>();
  const assembly = new BundleAssembly(input.groups);
  const storeBundle = async ({ files, bytes, offsets }: AssembledBundle) => {
    const sha256 = await sha256HexAsync(bytes);
    await r2(() => ARTIFACTS.put(blobKey(sha256), bytes, { sha256, httpMetadata: { contentType: BUNDLE_MEDIA_TYPE } }));
    bundles.set(bundleKey(files), { sha256, size: bytes.length, offsets });
  };
  // A file to convert is held from its read to its results: the budget bounds what is in memory meanwhile.
  const holding = byteBudget(CONVERSION_BYTES_IN_FLIGHT);
  let stored = 0;
  const storeOne = async (file: ScanReport['files'][number]) => {
    if (web?.wants(file.sha256) ?? false) await holding(file.size, () => storeHeld(file));
    else await storeHeld(file);
  };
  const storeHeld = async (file: ScanReport['files'][number]) => {
    await keepLease();
    await progress(stage, stored, unique.length);
    const key = keys.get(file.path);
    const missing = () => new Error(`The uploaded file ${file.path} is missing from staging.`);
    if (key === undefined) throw missing();
    const options = { sha256: file.sha256, httpMetadata: { contentType: 'application/octet-stream' } };
    const toConvert = web?.wants(file.sha256) ?? false;
    const held = claimed.has(file.path);
    const gone = () => new PermanentJobError(`The Registry no longer holds ${file.path}; upload it again.`);
    if (toConvert || file.size <= BUNDLE_FILE_MAX_BYTES) {
      let bytes: Uint8Array;
      if (held) {
        const read = await r2(async () => {
          const object = await readBlob(ARTIFACTS, blobKey(file.sha256));
          return object === null ? null : new Uint8Array(await object.arrayBuffer());
        });
        if (read === null || read.length !== file.size) throw gone();
        bytes = read;
        input.crc32s?.set(file.sha256, crc32Update(0, bytes));
      } else if (relay !== undefined && file.size <= RELAY_FILE_MAX_BYTES) {
        // A relay reads the upload and stores the blob with its own connections, and hands the bytes back.
        bytes = await relay.copy({
          from: key,
          to: input.destination(file.sha256, file.size),
          sha256: file.sha256,
          size: file.size,
        });
        input.crc32s?.set(file.sha256, crc32Update(0, bytes));
      } else {
        const read = await r2(async () => {
          const object = await STAGING.get(key);
          return object === null ? null : new Uint8Array(await object.arrayBuffer());
        });
        if (read === null) throw missing();
        bytes = read;
        input.crc32s?.set(file.sha256, crc32Update(0, bytes));
        await r2(() => ARTIFACTS.put(input.destination(file.sha256, file.size), bytes, options));
      }
      const bundle = assembly.add(file.sha256, bytes);
      if (bundle !== undefined) await storeBundle(bundle);
      if (toConvert) {
        const results = await web!.convert(file.sha256, bytes);
        for (const result of results) keep(result.sha256, result.bytes);
      }
      if (!assembly.has(file.sha256)) keep(file.sha256, bytes);
    } else if (held) {
      // Nothing reads a large file here, so the blob is only looked at: a release must not name a blob that is gone.
      await r2(async () => {
        if (input.crc32s === undefined) {
          const head = await ARTIFACTS.head(blobKey(file.sha256));
          if (head === null || head.size !== file.size) throw gone();
          return;
        }
        const object = await readBlob(ARTIFACTS, blobKey(file.sha256));
        if (object === null) throw gone();
        if (object.size !== file.size) {
          await object.body.cancel();
          throw gone();
        }
        input.crc32s.set(file.sha256, await crc32OfStream(object.body));
      });
    } else {
      await r2(async () => {
        const object = await STAGING.get(key);
        if (object === null) throw missing();
        const put = (body: ReadableStream<Uint8Array> | Uint8Array) =>
          ARTIFACTS.put(blobKey(file.sha256), body, options);
        if (input.crc32s === undefined) await put(await sizedBody(object));
        else input.crc32s.set(file.sha256, await copyWithCRC32(object, put));
      });
    }
    stored += 1;
    // Every file starts within a moment, so the count is also reported as each one ends.
    await progress(stage, stored, unique.length);
  };
  // Every video and SoundFont first, so the video Container can convert them while the rest is stored.
  const videos = unique.filter(
    (file) => isBGAVideoSource(file.path) || (input.containerSources?.has(file.sha256) ?? false),
  );
  await runWithConcurrency(videos, R2_CONCURRENCY, storeOne);
  input.onVideosStored();
  const storedFirst = new Set(videos.map((file) => file.sha256));
  const bySha256 = new Map(unique.map((file) => [file.sha256, file]));
  // A small video is in a group too, which it was added to as it was stored.
  const grouped = input.groups.map((files) =>
    files.flatMap((file) => bySha256.get(file.sha256) ?? []).filter((file) => !storedFirst.has(file.sha256)),
  );
  const rest = unique.filter((file) => !storedFirst.has(file.sha256) && !assembly.has(file.sha256));
  await Promise.all([
    // In the groups' order and `OPEN_BUNDLES` groups at a time, so only that many bundles' bytes are in memory.
    runOpenGroups(grouped, OPEN_BUNDLES, Math.max(CONVERSIONS_IN_FLIGHT, others), storeOne),
    runWithConcurrency(
      rest.filter((file) => web?.wants(file.sha256) ?? false),
      CONVERSIONS_IN_FLIGHT,
      storeOne,
    ),
    runWithConcurrency(
      rest.filter((file) => !(web?.wants(file.sha256) ?? false)),
      others,
      storeOne,
    ),
  ]);
  return bundles;
}

/** A bundle the preparation stored while it read the files. */
type StoredBundle = Omit<PreparedBundle, 'id'>;

/** What names a bundle's files, in their order. */
const bundleKey = (files: readonly { sha256: string }[]) => files.map((file) => file.sha256).join(',');

/** Bundles of one profile put together and stored at once: each is held whole in memory meanwhile. */
export const BUNDLES_IN_FLIGHT = 2;

/**
 * Stores the bundles of a profile's small assets (docs/registry-spec.md section 4.5): each is the files' bytes one
 * after another, under its own SHA-256 like any blob, `BUNDLES_IN_FLIGHT` at a time. `onBundle` is called before each
 * bundle is made. A bundle of the same files as one in `stored` is that one, and a bundle made here is added to
 * `stored`; otherwise a file comes from `cache` when it is there, and from the artifacts bucket otherwise, through
 * `r2`.
 */
async function storeBundles(
  runner: JobRunner,
  job: ClaimedJob,
  assets: readonly { sha256: string; size: number }[],
  input: {
    cache: ReadonlyMap<string, Uint8Array>;
    stored: Map<string, StoredBundle>;
    key: (sha256: string) => string;
    r2: <T>(task: () => Promise<T>) => Promise<T>;
    onBundle: () => Promise<void>;
  },
): Promise<PreparedBundle[]> {
  const { ARTIFACTS } = runner.env;
  if (ARTIFACTS === undefined) throw new Error('Storage is not configured.');
  const keepLease = leaseKeeper(runner, job);
  const groups = planBundles(assets);
  const bundles: PreparedBundle[] = Array.from({ length: groups.length });
  await runWithConcurrency(groups, BUNDLES_IN_FLIGHT, async (files, index) => {
    await input.onBundle();
    const key = bundleKey(files);
    const made = input.stored.get(key);
    if (made !== undefined) {
      bundles[index] = { id: bundleId(index), ...made };
      return;
    }
    const bytes = new Uint8Array(files.reduce((total, file) => total + file.size, 0));
    const offsets = new Map<string, number>();
    let offset = 0;
    for (const file of files) {
      offsets.set(file.sha256, offset);
      offset += file.size;
    }
    await runWithConcurrency(files, R2_CONCURRENCY, async (file) => {
      await keepLease();
      const body =
        input.cache.get(file.sha256) ??
        (await input.r2(async () => {
          const object = await readBlob(ARTIFACTS, input.key(file.sha256));
          return object === null ? undefined : new Uint8Array(await object.arrayBuffer());
        }));
      if (body?.length !== file.size) throw new Error(`The blob ${file.sha256} is missing or has another size.`);
      bytes.set(body, offsets.get(file.sha256)!);
    });
    const sha256 = await sha256HexAsync(bytes);
    await input.r2(() =>
      ARTIFACTS.put(blobKey(sha256), bytes, { sha256, httpMetadata: { contentType: BUNDLE_MEDIA_TYPE } }),
    );
    const bundle = { sha256, size: bytes.length, offsets };
    input.stored.set(key, bundle);
    bundles[index] = { id: bundleId(index), ...bundle };
  });
  return bundles;
}

interface DraftContext {
  config: StoredDraftConfig;
  publisher: { id: string; kind: 'artist' | 'team'; name: string };
  distributionId: string | null;
  addOnReleaseId: string | null;
  declarationUses: Record<RightsUse, boolean> | null;
  reportKey: string | null;
}

async function loadDraftContext(runner: JobRunner, job: ClaimedJob): Promise<DraftContext> {
  const { DB } = runner.env;
  const draft = await DB.prepare(
    `select d.config_json as config, d.distribution_id as distribution_id, d.add_on_release_id, p.id as publisher_id, p.kind as kind,
            p.display_name as name,
            (select uses_json from rights_declarations r where r.draft_id = d.id
              order by r.declared_at desc, r.id desc limit 1) as uses,
            (select case when j.state = 'succeeded' then j.report_key end from jobs j
              where j.draft_id = d.id and j.kind = 'scan' order by j.created_at desc, j.id desc limit 1) as report_key
     from drafts d join publishers p on p.id = d.publisher_id where d.id = ?`,
  )
    .bind(job.draft_id)
    .first<
      Row<'drafts', 'distribution_id' | 'add_on_release_id'> &
        Row<'publishers', 'kind'> & {
          config: Cell<'drafts', 'config_json'>;
          publisher_id: Cell<'publishers', 'id'>;
          name: Cell<'publishers', 'display_name'>;
          uses: Cell<'rights_declarations', 'uses_json'> | null;
          report_key: Cell<'jobs', 'report_key'>;
        }
    >();
  if (draft === null) throw new PermanentJobError('The draft is gone.');
  return {
    config: JSON.parse(draft.config) as StoredDraftConfig,
    publisher: { id: draft.publisher_id, kind: draft.kind, name: draft.name },
    distributionId: draft.distribution_id,
    addOnReleaseId: draft.add_on_release_id,
    declarationUses: draft.uses === null ? null : (JSON.parse(draft.uses) as Record<RightsUse, boolean>),
    reportKey: draft.report_key,
  };
}

/** The issuer a manifest names: the Registry's public origin, or a placeholder where it has no HTTPS one (local). */
export function issuerOf(publicOrigin: string | undefined): string {
  return publicOrigin?.startsWith('https://') ? new URL(publicOrigin).origin : 'https://registry.localhost';
}

/** Borrowed files already live under the main BMS; only the new upload is stored and zipped. */
function uploadedFilesOf(report: ScanReport): ScanReport {
  const { inherited } = report;
  if (inherited === undefined) return report;
  return { ...report, files: report.files.filter(({ path }) => !Object.hasOwn(inherited.assets, path)) };
}

const ownBlob = (asset: { blob?: { url: string } }) => asset.blob?.url.startsWith('files/') === true;

/** Loads a draft's settings and scan, checks the rights it declared and returns the input of its manifest. */
async function resolvePrepareInput(runner: JobRunner, job: ClaimedJob, random: () => string) {
  const context = await loadDraftContext(runner, job);
  if (context.reportKey === null) throw new PermanentJobError('The draft has no scan of its current files.');
  const reportObject = await runner.env.STAGING?.get(context.reportKey);
  if (reportObject === null || reportObject === undefined) throw new Error('The scan report is missing.');
  const scanned = await readScanReport(reportObject);
  if (scanned === undefined) {
    throw new PermanentJobError('The scan of the draft is of another version. Add or replace a file to scan it again.');
  }
  // The author has the charts that miss sounds delivered too.
  const report: ScanReport =
    context.config.missingSoundsAccepted === true
      ? { ...scanned, charts: scanned.charts.map((chart) => ({ ...chart, resolutionComplete: true })) }
      : scanned;
  const uploaded = uploadedFilesOf(report);
  const rights: Rights = {
    ...context.config.rights,
    webPlayback: context.config.rights?.webPlayback ?? false,
    originalDownload: context.config.rights?.originalDownload ?? false,
    derivatives: context.config.rights?.derivatives ?? false,
    bemuseDistribution: context.addOnReleaseId === null && (context.config.rights?.bemuseDistribution ?? false),
  };
  if (context.declarationUses === null) throw new PermanentJobError('Declare the rights before preparing.');
  const missing = missingRightsUses({ uses: context.declarationUses }, rights);
  if (missing.length > 0) throw new PermanentJobError(`Declare these uses first: ${missing.join(', ')}.`);
  const defaults = trackDefaults(report);
  const base =
    context.addOnReleaseId === null ? null : await addOnBaseForRelease(runner.env.DB, context.addOnReleaseId);
  if (context.addOnReleaseId !== null && base === null)
    throw new PermanentJobError('The main BMS is no longer available.');
  const track =
    base === null
      ? (context.config.track ?? {})
      : {
          title: base.title,
          artist: base.artist,
          genre: base.genre ?? undefined,
        };
  const genre = track.genre ?? defaults.genre;
  const trackNames = {
    title: track.title ?? defaults.title,
    artist: track.artist ?? defaults.artist,
    ...(genre ? { genre } : {}),
  };
  const manifestInput: ManifestInput = {
    issuer: issuerOf(runner.env.PUBLIC_ORIGIN),
    distributionId: context.distributionId ?? random(),
    trackId: base?.track_id ?? random(),
    releaseId: random(),
    revision: 1,
    publishedAt: new Date(runner.now()).toISOString(),
    publisher: context.publisher,
    track: trackNames,
    rights,
    report,
    chartIds: new Map(report.charts.map((chart) => [chart.path, random()])),
  };
  return { report, uploaded, rights, trackNames, manifestInput };
}

/**
 * Starts the ZIPs and the Bemuse export, which take the blobs stored before and nothing of each other, so they are
 * made at once, while the videos still convert (docs/registry-spec.md sections 4.4 and 6).
 */
function startArchivesAndBemuse(
  runner: JobRunner,
  job: ClaimedJob,
  input: {
    report: ScanReport;
    uploaded: ScanReport;
    rights: Rights;
    trackNames: ManifestInput['track'];
    chartIds: ManifestInput['chartIds'];
    settled: readonly ProfilePlan[];
    members: ReturnType<typeof bundleMembers>;
    stages: ReturnType<typeof sequencedProgress>;
    blobs: StoredBlobReader;
    crc32s: Map<string, number> | undefined;
    web: WebConversions | undefined;
  },
) {
  const { report, uploaded, rights, trackNames, settled, members, stages, blobs, crc32s, web } = input;
  const archiveSteps = [
    { done: 0, total: 0 },
    { done: 0, total: 0 },
  ];
  const archiveProgress =
    (index: number): ProgressReporter =>
    (_stage, done, total) => {
      archiveSteps[index] = { done, total };
      return stages.report(
        'archive',
        archiveSteps.reduce((sum, steps) => sum + steps.done, 0),
        archiveSteps.reduce((sum, steps) => sum + steps.total, 0),
      );
    };
  // The download profile's files under their new extensions, where the originals may be downloaded too.
  const download = settled.find((plan) => plan.id === 'native-web')?.converted;
  const archives = Promise.all([
    rights.originalDownload
      ? storeOriginalArchive(runner, job, {
          report: uploaded,
          blobKey: members.key,
          progress: archiveProgress(0),
          stored: blobs,
          ...(crc32s === undefined ? {} : { crc32s }),
        })
      : undefined,
    rights.originalDownload && rights.derivatives && download !== undefined && download.size > 0
      ? storeCompactArchive(runner, job, {
          sourceFiles: uploaded.files,
          converted: download,
          blobKey: members.key,
          progress: archiveProgress(1),
          stored: blobs,
          ...(crc32s === undefined ? {} : { crc32s }),
        })
      : undefined,
  ]).finally(() => stages.finish('archive'));
  const bemuseRun: Promise<BemuseExportResult | undefined> = (
    report.inherited === undefined
      ? exportBemuse(runner, job, {
          report,
          chartIds: input.chartIds,
          rights,
          track: trackNames,
          blobKey: members.key,
          progress: stages.report,
          stored: blobs,
          ...(web === undefined ? {} : { vorbisSounds: web.vorbisSounds }),
        })
      : Promise.resolve(undefined)
  ).finally(() => stages.finish('bemuse'));
  return { archives, bemuseRun };
}

/** What a finished preparation reports beside its manifest. */
function summarizePreparation(input: {
  prepared: ReturnType<typeof buildManifest>;
  report: ScanReport;
  bundles: number;
  web: WebConversions | undefined;
  webVideos: WebVideoConversions | undefined;
  webSoundFonts: WebSoundFontConversions | undefined;
  originalArchive: { size: number } | undefined;
  compactArchive: { size: number } | undefined;
  preview: { size: number } | undefined;
  bemuse: BemuseExportResult | undefined;
}): PrepareSummary {
  const { prepared, report, bundles, web, webVideos, webSoundFonts, bemuse } = input;
  const { originalArchive, compactArchive, preview } = input;
  return {
    profiles: prepared.manifest.profiles.map((profile) => profile.id),
    charts: prepared.manifest.charts.length,
    blobs: report.files.length,
    bytes: report.summary.bytes,
    bundles,
    ...(web === undefined && webVideos === undefined && webSoundFonts === undefined
      ? {}
      : {
          converted: {
            sounds: new Set([...(web?.sounds.keys() ?? []), ...(web?.vorbisSounds.keys() ?? [])]).size,
            images: new Set([...(web?.images.keys() ?? []), ...(web?.pngImages.keys() ?? [])]).size,
            videos: webVideos?.videos.size ?? 0,
            soundFonts: webSoundFonts?.soundFonts.size ?? 0,
            kept: (web?.kept ?? 0) + (webVideos?.kept ?? 0) + (webSoundFonts?.kept ?? 0),
            sourceBytes: (web?.sourceBytes ?? 0) + (webVideos?.sourceBytes ?? 0) + (webSoundFonts?.sourceBytes ?? 0),
            convertedBytes:
              (web?.convertedBytes ?? 0) + (webVideos?.convertedBytes ?? 0) + (webSoundFonts?.convertedBytes ?? 0),
          },
        }),
    excludedCharts: prepared.excludedCharts,
    ...(originalArchive === undefined ? {} : { originalArchive: { bytes: originalArchive.size } }),
    ...(compactArchive === undefined ? {} : { compactArchive: { bytes: compactArchive.size } }),
    ...(preview === undefined ? {} : { preview: { bytes: preview.size } }),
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
    const { report, uploaded, rights, trackNames, manifestInput } = await resolvePrepareInput(runner, job, random);
    // Built once before any file is stored, so a draft that cannot make a valid manifest fails at once.
    let prepared = buildManifest(manifestInput);
    const progress = progressReporter(runner, job);
    const assets = prepared.manifest.profiles.flatMap((profile) => profile.assets.filter(ownBlob));
    const assetPaths = assets.map((asset) => asset.sourcePath);
    const r2 = concurrencyLimit(R2_CONCURRENCY);
    const cache = new Map<string, Uint8Array>();
    // The CRC-32 of each original and each converted file for the ZIPs, computed as the files are read and converted
    // here so the ZIPs read them once less.
    const crc32s = rights.originalDownload ? new Map<string, number>() : undefined;
    const members = bundleMembers(
      runner.env.ARTIFACTS!,
      `drafts/${job.draft_id}/prepared/${job.generation}/${job.id}/members/${job.attempts}`,
    );
    const assetHashes = new Set(assets.map((asset) => asset.blob!.sha256));
    const conversions = await startWebConversions(runner, {
      destination: members.destination,
      report: uploaded,
      assetPaths,
      rights,
      blobKey,
      r2,
      ...(crc32s === undefined ? {} : { crc32s }),
      ...(runner.relay === undefined ? {} : { relay: runner.relay }),
    });
    // What runs at once after the files are stored shows as one stage after another, in this order.
    const stages = sequencedProgress(progress, ['archive', 'bemuse', 'video', 'soundfont', 'preview']);
    const soundFonts = soundFontSources(uploaded, assetPaths);
    // The videos convert while the other files are stored and converted, and show their progress once those are.
    let storing = true;
    let videoRun: Promise<WebVideoConversions | undefined> = Promise.resolve(undefined);
    let soundFontRun: Promise<WebSoundFontConversions | undefined> = Promise.resolve(undefined);
    const onVideosStored = () => {
      soundFontRun =
        soundFonts.length === 0
          ? Promise.resolve(undefined)
          : convertWebSoundFonts(runner, job, {
              sources: soundFonts,
              rights,
              blobKey: members.key,
              progress: (stage, done, total) => (storing ? Promise.resolve() : stages.report(stage, done, total)),
            });
      soundFontRun.catch(() => undefined);
      videoRun = convertWebVideos(runner, job, {
        report: uploaded,
        assetPaths,
        rights,
        blobKey: members.key,
        progress: (stage, done, total) => (storing ? Promise.resolve() : stages.report(stage, done, total)),
      });
      // Awaited below; a failure of the other files first must not leave it unhandled.
      videoRun.catch(() => undefined);
    };
    // The originals' bundles, which a profile delivering the originals takes as they are, are made as the files are
    // read. Where no profile delivers every original as it is, only the bundles before the first file a recipe takes
    // are made: the others would be blobs no release names.
    const originals = prepared.manifest.profiles[0]!.assets.filter(ownBlob);
    const originalBlobs = originals.map((asset) => asset.blob!);
    const groups =
      rights.originalDownload || conversions === undefined
        ? planBundles(originalBlobs)
        : planBundlesBeforeReplaced(originalBlobs, (index) => hasWebRecipe(originals[index]!.sourcePath));
    const stored = await storeAndConvert(runner, job, {
      ...(crc32s === undefined ? {} : { crc32s }),
      report: uploaded,
      web: conversions,
      destination: (sha256, size) => (assetHashes.has(sha256) ? members.destination(sha256, size) : blobKey(sha256)),
      r2,
      cache,
      progress,
      groups,
      containerSources: new Set(soundFonts.map((source) => source.sha256)),
      onVideosStored,
    });
    storing = false;

    const web = await conversions?.finish();
    // Each profile bundles the files it delivers, converted or not; a bundle two profiles share is stored once.
    const bundlesOf = async (plans: readonly ProfilePlan[], onBundle: (total: number) => Promise<void>) => {
      const standalone = buildManifest({ ...manifestInput, profiles: plans }).manifest.profiles.map((profile) =>
        profile.assets.filter(ownBlob).flatMap((a) => a.blob ?? []),
      );
      const total = standalone.reduce((sum, assets) => sum + planBundles(assets).length, 0);
      const bundled: ProfilePlan[] = [];
      for (const [index, plan] of plans.entries()) {
        bundled.push({
          ...plan,
          bundles: await storeBundles(runner, job, standalone[index]!, {
            cache,
            key: members.key,
            stored,
            r2,
            onBundle: () => onBundle(total),
          }),
        });
      }
      return bundled;
    };
    // The profiles no video is part of are bundled now, so the ZIPs read their small files from the bundles; the
    // browser profile, which delivers the converted videos, once the videos are.
    const settled = planWebProfiles(rights, web).filter((plan) => plan.id !== BROWSER_PROFILE_ID);
    let bundlesMade = 0;
    await bundlesOf(settled, async (total) => {
      await progress('bundle', bundlesMade, total);
      bundlesMade += 1;
    });
    const blobs = storedBlobReader({ bucket: runner.env.ARTIFACTS!, blobKey, r2, cache });
    blobs.add(stored.values());
    // The ZIPs and the Bemuse export start while the videos still convert.
    const { archives, bemuseRun } = startArchivesAndBemuse(runner, job, {
      report,
      uploaded,
      rights,
      trackNames,
      chartIds: manifestInput.chartIds,
      settled,
      members,
      stages,
      blobs,
      crc32s,
      web,
    });
    // An add-on is played with the main BMS, which has its own preview.
    const previewRun =
      report.inherited !== undefined || prepared.manifest.charts.some((chart) => chart.presentation?.preview)
        ? undefined
        : generateReleasePreview(runner, job, { report, rights, blobKey: members.key, progress: stages.report });
    const [[originalArchive, compactArchive], bemuse, webVideos, webSoundFonts, preview] = await Promise.all([
      archives,
      bemuseRun,
      videoRun.finally(() => stages.finish('video')),
      soundFontRun.finally(() => stages.finish('soundfont')),
      previewRun,
    ]);
    blobs.clear();
    const plans = planWebProfiles(rights, web, webVideos?.videos, webSoundFonts?.soundFonts);
    // The bundles made above are taken as they are; only the browser profile's are new, from the files in memory.
    const bundledPlans = await bundlesOf(plans, async () => undefined);
    await members.finish(stored.values(), cache, leaseKeeper(runner, job), runner.relay);
    // A session can switch to its blob only once the bundle or standalone copy is durable.
    await releaseStaging(runner, job, { generation: uploaded.generation, files: uploaded.files });
    const bundles = bundledPlans.reduce((total, plan) => total + (plan.bundles?.length ?? 0), 0);
    prepared = buildManifest({
      ...manifestInput,
      profiles: bundledPlans,
      ...(originalArchive === undefined ? {} : { originalArchive }),
      ...(compactArchive === undefined ? {} : { compactArchive }),
      ...(preview === undefined ? {} : { preview }),
      ...(bemuse !== undefined && bemuse.chartIds.length > 0
        ? { bemuse: { manifestURL: BEMUSE_SONG_URL, chartIds: bemuse.chartIds } }
        : {}),
    });
    await progress('manifest', 0, 1);
    key = preparedManifestKey(job.draft_id, job.generation, job.id);
    await runner.env.ARTIFACTS!.put(key, JSON.stringify(prepared.manifest), {
      httpMetadata: { contentType: 'application/json; charset=utf-8' },
    });
    summary = summarizePreparation({
      prepared,
      report,
      bundles,
      web,
      webVideos,
      webSoundFonts,
      originalArchive,
      compactArchive,
      preview,
      bemuse,
    });
  } catch (error) {
    const failure = error instanceof ManifestProblem ? new PermanentJobError(error.message, error.issues) : error;
    return failJobAttempt(runner, job, failure);
  }
  const finished = runner.now();
  const { DB } = runner.env;
  const draft = { id: job.draft_id, generation: job.generation };
  const notice = await registrationNoticeOf(DB, draft, 'ready', finished);
  await runChange(DB, {
    change: DB.prepare(
      `update jobs set state = 'succeeded', report_key = ?2, progress_json = ?3, lease_until = null, updated_at = ?4
       where id = ?1 and state = 'running' and attempts = ?5`,
    ).bind(job.id, key, JSON.stringify(summary), finished, job.attempts),
    next: new NextChange(
      DB,
      `update drafts set state = 'READY', updated_at = ?3
       where id = ?1 and generation = ?2 and state = 'PREPARING'`,
      [job.draft_id, job.generation, finished],
      {
        records: [
          systemAudit(runner, job, 'draft.prepare.finish', { generation: job.generation, profiles: summary.profiles }),
        ],
        notice,
      },
    ),
  });
  return 'succeeded';
}
