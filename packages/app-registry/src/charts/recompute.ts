import { computeManifestDigest, type BMSReleaseManifestV0, type CatalogChart } from '@be-music/registry-schema';
import * as v from 'valibot';
import { auditRecord } from '../audit.ts';
import { outboxRecord } from '../catalogs/events.ts';
import type { Actor, AppContext } from '../context.ts';
import { changeStatements, runChange } from '../db/change.ts';
import type { Cell, Row } from '../db/rows.ts';
import {
  courseFingerprints,
  type PublishedCourseDefinition,
  type PublishedCourseStage,
} from '../courses/definition.ts';
import { chartHashKey, stageHashes, type ChartHash } from '../courses/resolve.ts';
import { Problem } from '../http/problem.ts';
import { readStoredManifest } from '../prepare/stored-manifest.ts';
import { currentManifestKey, releaseManifestKey } from '../releases/manifest-path.ts';
import type { VideoConverter } from '../convert/converter.ts';
import { videoConverterOf } from '../jobs/dispatch.ts';
import { MAX_CHART_BYTES } from '../scan/analyze.ts';
import { CHART_FORMATS } from '../scan/chart-format.ts';
import { blobKey } from '../storage/blob-key.ts';
import { readBlob } from '../storage/blob-read.ts';
import { identifyChartFile } from './identify.ts';

/**
 * Computes the fingerprints the Registry has stored again, after a change of what a fingerprint covers
 * (docs/registry-operations.md section 5.3). A Release's come from its chart files, a Course's from the charts its
 * stages name. Nothing maps an old fingerprint to a new one, so running it again changes nothing more.
 */

/** Courses one request goes through; a Release is read alone, since its charts are parsed. */
export const COURSES_PER_PAGE = 50;

const page = {
  after: v.optional(v.pipe(v.string(), v.uuid())),
  apply: v.optional(v.boolean(), false),
};

export const recomputeSchema = v.variant('kind', [
  v.strictObject({
    kind: v.literal('releases'),
    /** Only the charts of this format, in the Releases that have one. */
    format: v.optional(v.picklist(CHART_FORMATS)),
    ...page,
  }),
  v.strictObject({ kind: v.literal('courses'), ...page }),
]);

type RecomputeInput = v.InferOutput<typeof recomputeSchema>;
type Input<Kind extends RecomputeInput['kind']> = Extract<RecomputeInput, { kind: Kind }>;

export interface RecomputedRelease {
  kind: 'releases';
  dryRun: boolean;
  /** The Release this page read, or `null` when none was left. */
  releaseId: string | null;
  /** How many of its charts were read. */
  charts: number;
  /** The charts stored under another fingerprint than their file has now. */
  changed: { path: string; from: string; to: string }[];
  /** What could not be computed again, and stays as it was. */
  problems: { path?: string; message: string }[];
  next: string | null;
}

export interface RecomputedCourses {
  kind: 'courses';
  dryRun: boolean;
  /** How many published Courses this page read. */
  courses: number;
  changed: { courseId: string; from: string; to: string }[];
  /** The Courses left as they are: these stages' chart files, from 1, have to be identified again to publish anew. */
  unresolved: { courseId: string; stages: number[] }[];
  next: string | null;
}

/** One page, from the ID after `after`. Without `apply` it only reports. */
export function recomputeFingerprints(
  c: AppContext,
  actor: Actor,
  input: RecomputeInput,
): Promise<RecomputedRelease | RecomputedCourses> {
  return input.kind === 'releases' ? recomputeRelease(c, actor, input) : recomputeCourses(c, actor, input);
}

type ReleaseRow = Row<
  'releases',
  'id' | 'manifest_key' | 'manifest_digest' | 'metadata_manifest_digest' | 'catalog_charts_json'
>;

type ChartRow = Row<'chart_revisions', 'id' | 'chart_id' | 'sha256' | 'chart_fingerprint'> &
  Row<'release_charts', 'source_path'>;

/**
 * The chart rows, the manifest and the catalog entry of one Release, in any state: a held one may be restored. The
 * published manifest is immutable (docs/registry-spec.md section 4.6), so the fingerprints go into a copy, which the
 * catalogs and the Release's details link from then on.
 */
async function recomputeRelease(c: AppContext, actor: Actor, input: Input<'releases'>): Promise<RecomputedRelease> {
  const { DB, ARTIFACTS: bucket } = c.env;
  if (!bucket) throw new Problem(503, 'storage-unavailable', 'Storage is not configured.');
  const format = input.format ?? null;
  const { results: releases } = await DB.prepare(
    `select r.id, r.manifest_key, r.manifest_digest, r.metadata_manifest_digest, r.catalog_charts_json from releases r
     where r.id > ?1 and (?2 is null or exists (
       select 1 from release_charts rc join chart_revisions cr on cr.id = rc.chart_revision_id
       where rc.release_id = r.id and cr.format = ?2))
     order by r.id limit 2`,
  )
    .bind(input.after ?? '', format)
    .all<ReleaseRow>();
  const [release] = releases;
  const result: RecomputedRelease = {
    kind: 'releases',
    dryRun: !input.apply,
    releaseId: release?.id ?? null,
    charts: 0,
    changed: [],
    problems: [],
    next: releases.length > 1 ? release!.id : null,
  };
  if (release === undefined) return result;

  const { results: rows } = await DB.prepare(
    `select cr.id, cr.chart_id, cr.sha256, cr.chart_fingerprint, rc.source_path from release_charts rc
       join chart_revisions cr on cr.id = rc.chart_revision_id
     where rc.release_id = ?1 and (?2 is null or cr.format = ?2) order by rc.source_path`,
  )
    .bind(release.id, format)
    .all<ChartRow>();
  result.charts = rows.length;
  /** Each chart's fingerprint as its file has it now, by chart ID. */
  const computed = new Map<string, string>();
  // One at a time: a chart may take megabytes, and more once parsed.
  for (const row of rows) {
    const read = await readFingerprint(bucket, row, videoConverterOf(c));
    if ('problem' in read) result.problems.push({ path: row.source_path, message: read.problem });
    else computed.set(row.chart_id, read.fingerprint);
  }

  const stale = new Map<string, string>();
  const note = (chartId: string, stored: string) => {
    const now = computed.get(chartId);
    if (now === undefined || now === stored) return false;
    if (!stale.has(chartId)) stale.set(chartId, stored);
    return true;
  };
  const revisions = rows
    .filter((row) => note(row.chart_id, row.chart_fingerprint))
    .map((row) => ({ id: row.id, fingerprint: computed.get(row.chart_id)! }));

  const withFingerprint = <Chart extends { chartId: string; chartFingerprint: string }>(chart: Chart): Chart =>
    note(chart.chartId, chart.chartFingerprint) ? { ...chart, chartFingerprint: computed.get(chart.chartId)! } : chart;
  let manifest: BMSReleaseManifestV0 | undefined;
  let catalogCharts: CatalogChart[] | undefined;
  try {
    const stored = await readManifest(bucket, release);
    const charts = stored.charts.map(withFingerprint);
    if (charts.some((chart, index) => chart !== stored.charts[index])) manifest = { ...stored, charts };
    if (release.catalog_charts_json !== null) {
      const listed = JSON.parse(release.catalog_charts_json) as CatalogChart[];
      const updated = listed.map(withFingerprint);
      if (updated.some((chart, index) => chart !== listed[index])) catalogCharts = updated;
    }
  } catch (error) {
    // The catalog entry stays with the manifest: a player opens a chart only when the two name the same fingerprint.
    if (!(error instanceof Problem)) throw error;
    result.problems.push({ message: error.message });
  }

  const paths = new Map(rows.map((row) => [row.chart_id, row.source_path]));
  result.changed = [...stale].map(([chartId, from]) => ({
    path: paths.get(chartId)!,
    from,
    to: computed.get(chartId)!,
  }));
  if (!input.apply || result.changed.length === 0) return result;

  let metadataDigest = release.metadata_manifest_digest;
  if (manifest !== undefined) {
    const digest = computeManifestDigest(manifest);
    metadataDigest = digest === release.manifest_digest ? null : digest;
    if (metadataDigest !== null) {
      await bucket.put(releaseManifestKey(release.id, metadataDigest), JSON.stringify(manifest), {
        httpMetadata: { contentType: 'application/json; charset=utf-8' },
      });
    }
  }
  await runChange(DB, {
    before: [
      DB.prepare(
        `update chart_revisions set chart_fingerprint = json_extract(j.value, '$.fingerprint') from json_each(?1) j
       where chart_revisions.id = json_extract(j.value, '$.id')`,
      ).bind(JSON.stringify(revisions)),
    ],
    change: DB.prepare(
      `update releases set metadata_manifest_digest = ?2, catalog_charts_json = ?3
         where id = ?1 and metadata_manifest_digest is ?4`,
    ).bind(
      release.id,
      metadataDigest,
      catalogCharts === undefined ? release.catalog_charts_json : JSON.stringify(catalogCharts),
      release.metadata_manifest_digest,
    ),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        action: 'release.recompute-fingerprints',
        targetId: release.id,
        detail: { charts: result.changed },
      }),
      outboxRecord(c, 'release.catalog-metadata-refreshed', { releaseId: release.id }),
    ],
  });
  return result;
}

/** The fingerprint a stored chart file has now, or why it cannot be told. */
async function readFingerprint(
  bucket: R2Bucket,
  row: ChartRow,
  converter: VideoConverter | undefined,
): Promise<{ fingerprint: string } | { problem: string }> {
  const object = await readBlob(bucket, blobKey(row.sha256));
  if (object === null) return { problem: 'The chart file is not stored.' };
  // The Container analyzed it in the scan too; its sounds do not count in a fingerprint, so none has to resolve.
  if (object.size > MAX_CHART_BYTES && converter?.analyzeChart !== undefined) {
    await object.body.cancel();
    const { chart } = await converter.analyzeChart({
      chart: { path: row.source_path, size: object.size, sha256: row.sha256 },
      paths: [],
      source: { bucket: 'artifacts', key: blobKey(row.sha256) },
    });
    return chart === undefined ? { problem: 'The chart could not be read.' } : { fingerprint: chart.chartFingerprint };
  }
  const read = identifyChartFile(row.source_path, new Uint8Array(await object.arrayBuffer()));
  if ('problem' in read) return read;
  if (read.identity.sha256 !== row.sha256) return { problem: 'The stored chart file does not match its SHA-256.' };
  return { fingerprint: read.identity.chartFingerprint };
}

/** The manifest the catalogs link: the published one, or its copy made since. */
async function readManifest(bucket: R2Bucket, release: ReleaseRow): Promise<BMSReleaseManifestV0> {
  const object = await bucket.get(currentManifestKey(release));
  if (object === null) throw new Problem(409, 'artifact-missing', 'The manifest is not stored.');
  return readStoredManifest(object);
}

type CourseRevisionRow = Row<'courses', 'id'> &
  Row<'course_revisions', 'course_fingerprint' | 'definition_json'> & { revision_id: Cell<'course_revisions', 'id'> };

/**
 * The stages' chart fingerprints and the course fingerprint of each Course's latest revision, under the same revision
 * number: what the author published is the same. It reads the charts' rows, so the Releases come first.
 */
async function recomputeCourses(c: AppContext, actor: Actor, input: Input<'courses'>): Promise<RecomputedCourses> {
  const { DB } = c.env;
  const { results } = await DB.prepare(
    `select c.id, r.id as revision_id, r.course_fingerprint, r.definition_json from courses c
       join course_revisions r on r.id = c.current_revision_id
     where c.id > ? order by c.id limit ${COURSES_PER_PAGE + 1}`,
  )
    .bind(input.after ?? '')
    .all<CourseRevisionRow>();
  const courses = results
    .slice(0, COURSES_PER_PAGE)
    .map((row) => ({ row, definition: JSON.parse(row.definition_json) as PublishedCourseDefinition }));
  const result: RecomputedCourses = {
    kind: 'courses',
    dryRun: !input.apply,
    courses: courses.length,
    changed: [],
    unresolved: [],
    next: results.length > COURSES_PER_PAGE ? courses.at(-1)!.row.id : null,
  };
  const known = await storedFingerprints(
    DB,
    courses.flatMap(({ definition }) => definition.stages.flatMap(stageHashes)),
  );
  const statements: D1PreparedStatement[] = [];
  for (const { row, definition } of courses) {
    const found = definition.stages.map((stage) => stageFingerprint(stage, known));
    const unresolved = found.flatMap((fingerprint, index) => (fingerprint === undefined ? [index + 1] : []));
    if (unresolved.length > 0) {
      result.unresolved.push({ courseId: row.id, stages: unresolved });
      continue;
    }
    const updated: PublishedCourseDefinition = {
      ...definition,
      stages: definition.stages.map((stage, index) => ({
        ...stage,
        chartFingerprint: found[index]!,
      })),
    };
    const fingerprint = courseFingerprints(updated).intended;
    if (fingerprint === row.course_fingerprint) continue;
    result.changed.push({ courseId: row.id, from: row.course_fingerprint, to: fingerprint });
    statements.push(
      ...changeStatements(DB, {
        change: DB.prepare(
          'update course_revisions set course_fingerprint = ?2, definition_json = ?3 where id = ?1',
        ).bind(row.revision_id, fingerprint, JSON.stringify(updated)),
        records: [
          auditRecord(c, {
            actorSub: actor.sub,
            action: 'course.recompute-fingerprints',
            targetId: row.id,
            detail: { revisionId: row.revision_id, from: row.course_fingerprint, to: fingerprint },
          }),
        ],
      }),
    );
  }
  if (input.apply && statements.length > 0) await DB.batch(statements);
  return result;
}

/**
 * The fingerprints stored for the charts with these hashes, by {@link chartHashKey}: those of every Release, whether
 * or not it is public, since a Course may have been published while it was, and those of the identified files, `null`
 * for an outdated one.
 */
async function storedFingerprints(
  DB: D1Database,
  hashes: readonly ChartHash[],
): Promise<Map<string, Set<string | null>>> {
  const values = (kind: ChartHash['kind']) =>
    JSON.stringify([...new Set(hashes.filter((hash) => hash.kind === kind).map(({ hash }) => hash))]);
  const named = 'sha256 in (select value from json_each(?1)) or md5 in (select value from json_each(?2))';
  const { results } = await DB.prepare(
    `select sha256, md5, chart_fingerprint from chart_revisions where ${named}
     union select sha256, md5, iif(outdated, null, chart_fingerprint) from chart_identities where ${named}`,
  )
    .bind(values('sha256'), values('md5'))
    .all<Row<'chart_revisions', 'sha256' | 'md5' | 'chart_fingerprint'>>();
  const known = new Map<string, Set<string | null>>();
  for (const row of results) {
    for (const kind of ['sha256', 'md5'] as const) {
      const key = chartHashKey({ kind, hash: row[kind] });
      known.set(key, (known.get(key) ?? new Set()).add(row.chart_fingerprint));
    }
  }
  return known;
}

/**
 * The fingerprint a published stage's chart has now, by its strongest hash the Registry knows, or `undefined` when its
 * file has to be identified again. A chart whose file the Registry never read keeps the fingerprint the Scoreboard gave.
 */
function stageFingerprint(
  stage: PublishedCourseStage,
  known: ReadonlyMap<string, ReadonlySet<string | null>>,
): string | undefined {
  const stored = stageHashes(stage)
    .map((hash) => known.get(chartHashKey(hash)))
    .find((set) => set !== undefined);
  if (stored === undefined) return stage.chartFingerprint;
  const current = [...stored].filter((fingerprint) => fingerprint !== null);
  if (current.includes(stage.chartFingerprint)) return stage.chartFingerprint;
  return current.length === 1 ? current[0] : undefined;
}
