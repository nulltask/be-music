import * as v from 'valibot';
import { searchTextCondition } from '../browse/search-text.ts';
import { LISTED_RELEASE } from '../catalogs/build.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
import { chartHashKey, resolveChartHashes } from '../courses/resolve.ts';
import { tableHeaderCourse, type PublishedCourseDefinition } from '../courses/definition.ts';
import { TABLE_VISIBILITIES, type TableState, type TableVisibility } from '../db/schema.ts';
import { publisherAllows, requirePublisher } from '../drafts/access.ts';
import { notFound, Problem, type ProblemIssue } from '../http/problem.ts';
import { searchableSlug, teamSlugSchema } from '../publishers/teams.ts';
import { DEFAULT_PAGE_SIZE, isUniqueViolation, type SearchQuery } from '../publishers/publishers.ts';
import {
  MAX_TABLE_ENTRIES,
  storedEntry,
  tableDigest,
  tableEntrySchema,
  tableHeader,
  tableMetadataSchema,
  type StoredTableEntry,
  type TableEntry,
  type TableMetadata,
} from './format.ts';

export const tableCreateSchema = v.strictObject({
  ownerPublisherId: v.pipe(v.string(), v.uuid()),
  /** Optional: the new table's ID stands in for it. */
  slug: v.optional(teamSlugSchema),
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)),
  symbol: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(8)),
  visibility: v.optional(v.picklist(TABLE_VISIBILITIES)),
});

/** A draft edit: metadata fields, and the entries replaced whole. */
export const tableDraftPatchSchema = v.strictObject({
  ...v.partial(tableMetadataSchema).entries,
  entries: v.optional(v.pipe(v.array(tableEntrySchema), v.maxLength(MAX_TABLE_ENTRIES))),
});
export type TableDraftPatch = v.InferOutput<typeof tableDraftPatchSchema>;

interface TableRow {
  id: string;
  owner_publisher_id: string;
  slug: string;
  name: string;
  symbol: string;
  visibility: TableVisibility;
  state: TableState;
  current_revision_id: string | null;
  next_revision: number;
  created_at: number;
  updated_at: number;
  owner_kind: 'artist' | 'team';
  owner_slug: string;
  owner_name: string;
  owner_status: string;
  revision: number | null;
  header_key: string | null;
  data_key: string | null;
  digest: string | null;
  entry_count: number | null;
  published_at: number | null;
}

export interface TableView {
  id: string;
  slug: string;
  name: string;
  symbol: string;
  visibility: TableVisibility;
  state: TableState;
  owner: { id: string; kind: 'artist' | 'team'; slug: string; name: string };
  currentRevision: { id: string; revision: number; digest: string; entries: number; publishedAt: string } | null;
  /** The table URL players and beatoraja add, once published. */
  tableURL: string | null;
  createdAt: string;
  updatedAt: string;
}

const TABLE_SELECT = `select t.*, p.kind as owner_kind, p.slug as owner_slug, p.display_name as owner_name,
    p.status as owner_status, r.revision, r.header_key, r.data_key, r.digest, r.entry_count, r.published_at
  from difficulty_tables t join publishers p on p.id = t.owner_publisher_id
    left join difficulty_table_revisions r on r.id = t.current_revision_id`;

const registryOrigin = (c: AppContext) => c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin;

async function loadTableRow(c: AppContext, where: 'id' | 'slug', value: string): Promise<TableRow | undefined> {
  return (await c.env.DB.prepare(`${TABLE_SELECT} where t.${where} = ?`).bind(value).first<TableRow>()) ?? undefined;
}

const isPubliclyReadable = (row: TableRow) =>
  row.state === 'published' &&
  row.visibility !== 'private' &&
  row.owner_status === 'active' &&
  row.current_revision_id !== null;

function tableView(c: AppContext, row: TableRow): TableView {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    symbol: row.symbol,
    visibility: row.visibility,
    state: row.state,
    owner: { id: row.owner_publisher_id, kind: row.owner_kind, slug: row.owner_slug, name: row.owner_name },
    currentRevision:
      row.current_revision_id === null
        ? null
        : {
            id: row.current_revision_id,
            revision: row.revision!,
            digest: row.digest!,
            entries: row.entry_count!,
            publishedAt: new Date(row.published_at!).toISOString(),
          },
    tableURL: isPubliclyReadable(row) ? `${registryOrigin(c)}/tables/${row.slug}/` : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

/**
 * The table, if the actor may `action` it (section 3.7): tables are often kept by many people, so every member of the
 * owning Team edits the draft, and owners, admins and the Artist publish. 404 when they cannot read it.
 */
async function tableFor(c: AppContext, actor: Actor, tableId: string, action: 'author' | 'publish') {
  const row = await loadTableRow(c, 'id', tableId);
  if (row === undefined) throw notFound('The difficulty table');
  if ((await publisherAllows(c, actor, row.owner_publisher_id, action)) !== undefined) return row;
  if (!isPubliclyReadable(row) && (await publisherAllows(c, actor, row.owner_publisher_id, 'author')) === undefined) {
    throw notFound('The difficulty table');
  }
  throw new Problem(403, 'forbidden', 'You cannot change this difficulty table.');
}

function auditStatement(
  c: AppContext,
  actor: Actor,
  publisherId: string,
  action: string,
  targetId: string,
  detail: Record<string, unknown>,
  condition = '1',
) {
  return c.env.DB.prepare(
    `insert into audit_events (id, actor_sub, publisher_id, action, target_id, request_id, created_at, detail_json)
     select ?, ?, ?, ?, ?, ?, ?, ? where ${condition}`,
  ).bind(
    newId(c),
    actor.sub,
    publisherId,
    action,
    targetId,
    c.get('requestId'),
    c.get('deps').now(),
    JSON.stringify(detail),
  );
}

export const tableSearchText = (slug: string, name: string) =>
  `${slug} ${name}`.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/** Creates a difficulty table with an empty draft; nothing is served until its first revision. */
export async function createTable(
  c: AppContext,
  actor: Actor,
  input: v.InferOutput<typeof tableCreateSchema>,
): Promise<TableView> {
  const publisher = await requirePublisher(c, actor, input.ownerPublisherId, 'author');
  const id = newId(c);
  const slug = input.slug ?? id;
  const now = c.get('deps').now();
  const metadata: TableMetadata = {
    name: input.name,
    symbol: input.symbol,
    visibility: input.visibility ?? 'public',
    levelOrder: [],
    courseIds: [],
  };
  const DB = c.env.DB;
  try {
    await DB.batch([
      DB.prepare(
        `insert into difficulty_tables (id, owner_publisher_id, slug, name, symbol, visibility, state,
           current_revision_id, next_revision, search_text, created_at, updated_at)
         values (?, ?, ?, ?, ?, ?, 'draft', null, 1, ?, ?, ?)`,
      ).bind(
        id,
        publisher.id,
        slug,
        input.name,
        input.symbol,
        metadata.visibility,
        tableSearchText(searchableSlug(id, slug), input.name),
        now,
        now,
      ),
      DB.prepare(
        `insert into difficulty_table_drafts (table_id, generation, metadata_json, updated_by_account_sub, updated_at)
         values (?, 1, ?, ?, ?)`,
      ).bind(id, JSON.stringify(metadata), actor.sub, now),
      auditStatement(c, actor, publisher.id, 'table.create', id, { slug }),
    ]);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new Problem(409, 'slug-taken', 'Another difficulty table already uses this slug.');
    }
    throw error;
  }
  return tableView(c, (await loadTableRow(c, 'id', id))!);
}

/** A table anyone may read, or that the actor may edit; 404 otherwise. */
export async function loadTable(c: AppContext, actor: Actor | null, tableId: string): Promise<TableView> {
  const row = await loadTableRow(c, 'id', tableId);
  const visible =
    row !== undefined &&
    (isPubliclyReadable(row) ||
      (actor !== null && (await publisherAllows(c, actor, row.owner_publisher_id, 'author')) !== undefined));
  if (!visible) throw notFound('The difficulty table');
  return tableView(c, row);
}

/** A page of public, published tables whose slug or name contains `q`, newest first (IDs are UUID v7). */
export async function searchTables(c: AppContext, query: SearchQuery & { ownerPublisherId?: string }) {
  const limit = query.limit ?? DEFAULT_PAGE_SIZE;
  const conditions = [`t.state = 'published'`, `t.visibility = 'public'`, `p.status = 'active'`];
  const params: string[] = [];
  const normalized = query.q === undefined ? '' : tableSearchText('', query.q);
  if (normalized !== '') {
    const search = searchTextCondition('t', 'difficulty_tables_search', normalized);
    conditions.push(search.sql);
    params.push(search.param);
  }
  if (query.ownerPublisherId !== undefined) {
    conditions.push('t.owner_publisher_id = ?');
    params.push(query.ownerPublisherId);
  }
  if (query.cursor !== undefined) {
    conditions.push('t.id < ?');
    params.push(query.cursor);
  }
  const rows = await c.env.DB.prepare(
    `${TABLE_SELECT} where ${conditions.join(' and ')} order by t.id desc limit ${limit + 1}`,
  )
    .bind(...params)
    .all<TableRow>();
  const items = rows.results.slice(0, limit);
  return {
    items: items.map((row) => tableView(c, row)),
    nextCursor: rows.results.length > limit ? items.at(-1)!.id : null,
  };
}

export interface TableDraftView extends TableMetadata {
  tableId: string;
  generation: number;
  entries: (TableEntry & { chartFingerprint?: string })[];
  updatedAt: string;
}

interface DraftEntryRow {
  md5: string;
  sha256: string | null;
  chart_fingerprint: string | null;
  level: string;
  title: string | null;
  artist: string | null;
  url: string | null;
  url_diff: string | null;
  comment: string | null;
  release_id: string | null;
}

async function readDraft(c: AppContext, tableId: string): Promise<TableDraftView> {
  const DB = c.env.DB;
  const draft = await DB.prepare(
    'select generation, metadata_json, updated_at from difficulty_table_drafts where table_id = ?',
  )
    .bind(tableId)
    .first<{ generation: number; metadata_json: string; updated_at: number }>();
  if (draft === null) throw notFound('The difficulty table draft');
  const rows = await DB.prepare(
    `select md5, sha256, chart_fingerprint, level, title, artist, url, url_diff, comment, release_id
     from difficulty_table_draft_entries where table_id = ? order by position`,
  )
    .bind(tableId)
    .all<DraftEntryRow>();
  const optional = <K extends string>(key: K, value: string | null) =>
    (value === null ? {} : { [key]: value }) as Partial<Record<K, string>>;
  return {
    tableId,
    generation: draft.generation,
    ...(JSON.parse(draft.metadata_json) as TableMetadata),
    entries: rows.results.map((row) => ({
      md5: row.md5,
      level: row.level,
      ...optional('sha256', row.sha256),
      ...optional('title', row.title),
      ...optional('artist', row.artist),
      ...optional('url', row.url),
      ...optional('urlDiff', row.url_diff),
      ...optional('comment', row.comment),
      ...optional('releaseId', row.release_id),
      ...optional('chartFingerprint', row.chart_fingerprint),
    })),
    updatedAt: new Date(draft.updated_at).toISOString(),
  };
}

/** The draft of a table the actor may edit. */
export async function loadTableDraft(c: AppContext, actor: Actor, tableId: string): Promise<TableDraftView> {
  await tableFor(c, actor, tableId, 'author');
  return readDraft(c, tableId);
}

/** What the listed Releases an entry may link hold: each chart's hashes and the Release's Track. */
async function listedReleaseCharts(c: AppContext, releaseIds: readonly string[]) {
  const found = new Map<string, { trackId: string; charts: { md5: string; sha256: string; fingerprint: string }[] }>();
  if (releaseIds.length === 0) return found;
  const rows = await c.env.DB.prepare(
    `select r.id as release_id, d.track_id, cr.md5, cr.sha256, cr.chart_fingerprint from releases r
       join distributions d on d.id = r.distribution_id
       join release_charts rc on rc.release_id = r.id
       join chart_revisions cr on cr.id = rc.chart_revision_id
     where r.id in (select value from json_each(?)) and ${LISTED_RELEASE}`,
  )
    .bind(JSON.stringify([...new Set(releaseIds)]))
    .all<{ release_id: string; track_id: string; md5: string; sha256: string; chart_fingerprint: string }>();
  for (const row of rows.results) {
    const release = found.get(row.release_id) ?? { trackId: row.track_id, charts: [] };
    release.charts.push({ md5: row.md5, sha256: row.sha256, fingerprint: row.chart_fingerprint });
    found.set(row.release_id, release);
  }
  return found;
}

/** The published Courses a header lists, in order; each must be published, not private, and fit a table header. */
async function headerCourses(c: AppContext, courseIds: readonly string[]) {
  const issues: ProblemIssue[] = [];
  if (courseIds.length === 0) return { courses: [], issues };
  const rows = await c.env.DB.prepare(
    `select co.id, r.definition_json from courses co join course_revisions r on r.id = co.current_revision_id
       join publishers p on p.id = co.owner_publisher_id
     where co.id in (select value from json_each(?)) and co.state = 'published' and co.visibility <> 'private'
       and p.status = 'active'`,
  )
    .bind(JSON.stringify(courseIds))
    .all<{ id: string; definition_json: string }>();
  const byId = new Map(
    rows.results.map((row) => [row.id, JSON.parse(row.definition_json) as PublishedCourseDefinition]),
  );
  const courses: Record<string, unknown>[] = [];
  for (const [index, id] of courseIds.entries()) {
    const definition = byId.get(id);
    const course = definition === undefined ? undefined : tableHeaderCourse(definition);
    if (course === undefined) {
      issues.push({
        path: `courseIds.${index}`,
        message: definition === undefined ? 'No such published Course.' : 'A table header has no NONSTOP course.',
      });
    } else courses.push(course);
  }
  return { courses, issues };
}

/**
 * The entries as they are kept: each linking a Release must name one of that listed Release's charts, and gets its
 * chart fingerprint (and, when `publishing`, its Track page as `url` unless it has one); any other gets the chart
 * fingerprint the Registry or Scoreboard knows its hashes by, if any. The draft keeps the author's own URLs only.
 */
async function checkedEntries(c: AppContext, entries: readonly TableEntry[], publishing: boolean) {
  const issues: ProblemIssue[] = [];
  const releases = await listedReleaseCharts(
    c,
    entries.flatMap((entry) => (entry.releaseId === undefined ? [] : [entry.releaseId])),
  );
  const external = entries.filter((entry) => entry.releaseId === undefined);
  const known = await resolveChartHashes(
    c.env,
    external.flatMap((entry) => [
      { kind: 'md5' as const, hash: entry.md5 },
      ...(entry.sha256 === undefined ? [] : [{ kind: 'sha256' as const, hash: entry.sha256 }]),
    ]),
  );
  const origin = registryOrigin(c);
  const checked = entries.map((entry, index): TableEntry & { chartFingerprint?: string } => {
    if (entry.releaseId === undefined) {
      const fingerprints = [
        ...(entry.sha256 === undefined ? [] : [known.get(chartHashKey({ kind: 'sha256', hash: entry.sha256 }))]),
        known.get(chartHashKey({ kind: 'md5', hash: entry.md5 })),
      ].find((set) => set !== undefined && set.size === 1);
      return { ...entry, ...(fingerprints === undefined ? {} : { chartFingerprint: [...fingerprints][0]! }) };
    }
    const release = releases.get(entry.releaseId);
    const chart = release?.charts.find(
      (candidate) => candidate.md5 === entry.md5 && (entry.sha256 === undefined || candidate.sha256 === entry.sha256),
    );
    if (release === undefined || chart === undefined) {
      issues.push({
        path: `entries.${index}`,
        message:
          release === undefined
            ? 'The Release is not published publicly.'
            : 'The Release delivers no chart with these hashes.',
      });
      return entry;
    }
    return {
      ...entry,
      sha256: chart.sha256,
      ...(publishing && entry.url === undefined ? { url: `${origin}/tracks/${release.trackId}` } : {}),
      chartFingerprint: chart.fingerprint,
    };
  });
  return { entries: checked, issues };
}

const draftChanged = () =>
  new Problem(409, 'generation-mismatch', 'The difficulty table changed since you read it; read it again and retry.');

/**
 * Edits a table's draft against the generation in `If-Match`. Entries linking a Release must name one of its charts
 * and the Release must be listed; the Courses must be published. Every statement runs only while the draft is still
 * at that generation, the last advancing it, so of two edits racing only one applies.
 */
export async function updateTableDraft(
  c: AppContext,
  actor: Actor,
  tableId: string,
  generation: number,
  patch: TableDraftPatch,
): Promise<TableDraftView> {
  const row = await tableFor(c, actor, tableId, 'author');
  const draft = await readDraft(c, tableId);
  if (draft.generation !== generation) throw draftChanged();
  const { entries: patchEntries, ...metadataPatch } = patch;
  const metadata: TableMetadata = {
    name: metadataPatch.name ?? draft.name,
    symbol: metadataPatch.symbol ?? draft.symbol,
    visibility: metadataPatch.visibility ?? draft.visibility,
    levelOrder: metadataPatch.levelOrder ?? draft.levelOrder,
    courseIds: metadataPatch.courseIds ?? draft.courseIds,
  };
  const courseIssues = (await headerCourses(c, metadata.courseIds)).issues;
  const checked = patchEntries === undefined ? undefined : await checkedEntries(c, patchEntries, false);
  const issues = [...courseIssues, ...(checked?.issues ?? [])];
  if (issues.length > 0) {
    throw new Problem(409, 'entry-not-allowed', 'The difficulty table cannot list some of these.', issues);
  }
  const DB = c.env.DB;
  const unchanged = `exists (select 1 from difficulty_table_drafts where table_id = ?1 and generation = ?2)`;
  const statements: D1PreparedStatement[] = [];
  if (checked !== undefined) {
    statements.push(
      DB.prepare(`delete from difficulty_table_draft_entries where table_id = ?1 and ${unchanged}`).bind(
        tableId,
        generation,
      ),
      DB.prepare(
        `insert into difficulty_table_draft_entries (table_id, position, md5, sha256, chart_fingerprint, level, title,
           artist, url, url_diff, comment, release_id)
         select ?1, cast(j.key as integer), json_extract(j.value, '$.md5'), json_extract(j.value, '$.sha256'),
           json_extract(j.value, '$.chartFingerprint'), json_extract(j.value, '$.level'),
           json_extract(j.value, '$.title'), json_extract(j.value, '$.artist'), json_extract(j.value, '$.url'),
           json_extract(j.value, '$.urlDiff'), json_extract(j.value, '$.comment'), json_extract(j.value, '$.releaseId')
         from json_each(?3) j where ${unchanged}`,
      ).bind(tableId, generation, JSON.stringify(checked.entries)),
    );
  }
  statements.push(
    DB.prepare(
      `update difficulty_table_drafts set generation = ?2 + 1, metadata_json = ?3, updated_by_account_sub = ?4,
         updated_at = ?5 where table_id = ?1 and generation = ?2`,
    ).bind(tableId, generation, JSON.stringify(metadata), actor.sub, c.get('deps').now()),
    auditStatement(
      c,
      actor,
      row.owner_publisher_id,
      'table.draft.update',
      tableId,
      { generation: generation + 1, fields: Object.keys(patch) },
      'changes() > 0',
    ),
  );
  const results = await DB.batch(statements);
  if (results.at(-2)!.meta.changes === 0) throw draftChanged();
  return readDraft(c, tableId);
}

const revisionKey = (tableId: string, revisionId: string, file: 'header.json' | 'data.json') =>
  `tables/${tableId}/${revisionId}/${file}`;

/**
 * Publishes the draft as the table's next revision (section 3.7): its `header.json` and `data.json` go to R2, then one
 * D1 batch records the revision only if the draft is still at the generation the author saw and the revision is still
 * free. The entries and Courses are checked again, as Releases may have been taken down since the draft was saved.
 */
export async function publishTable(c: AppContext, actor: Actor, tableId: string, generation: number) {
  const row = await tableFor(c, actor, tableId, 'publish');
  const draft = await readDraft(c, tableId);
  if (draft.generation !== generation) throw draftChanged();
  if (draft.entries.length === 0) {
    throw new Problem(409, 'invalid-state', 'Add at least one chart before publishing the difficulty table.');
  }
  const bucket = c.env.ARTIFACTS;
  if (bucket === undefined) throw new Problem(503, 'not-configured', 'The artifacts bucket is not configured.');
  const entries = draft.entries.map(({ chartFingerprint: _chartFingerprint, ...entry }) => entry);
  const checked = await checkedEntries(c, entries, true);
  const { courses, issues: courseIssues } = await headerCourses(c, draft.courseIds);
  const issues = [...courseIssues, ...checked.issues];
  if (issues.length > 0) {
    throw new Problem(409, 'entry-not-allowed', 'The difficulty table can no longer list some of these.', issues);
  }
  const header = tableHeader(draft, courses);
  const stored: StoredTableEntry[] = checked.entries.map(({ chartFingerprint: _fingerprint, ...entry }) =>
    storedEntry(entry),
  );
  const digest = tableDigest(header, stored);
  const revisionId = newId(c);
  const revision = row.next_revision;
  const headerKey = revisionKey(tableId, revisionId, 'header.json');
  const dataKey = revisionKey(tableId, revisionId, 'data.json');
  const json = { httpMetadata: { contentType: 'application/json; charset=utf-8' } };
  await Promise.all([
    bucket.put(headerKey, JSON.stringify(header), json),
    bucket.put(dataKey, JSON.stringify(stored), json),
  ]);
  const now = c.get('deps').now();
  const DB = c.env.DB;
  const published = `exists (select 1 from difficulty_table_revisions where id = ?1)`;
  const [inserted] = await DB.batch([
    DB.prepare(
      `insert into difficulty_table_revisions (id, table_id, revision, header_key, data_key, digest, entry_count,
         published_by_account_sub, published_at)
       select ?3, ?1, ?4, ?5, ?6, ?7, ?8, ?9, ?10
       where exists (select 1 from difficulty_table_drafts where table_id = ?1 and generation = ?2)
         and exists (select 1 from difficulty_tables where id = ?1 and next_revision = ?4)`,
    ).bind(tableId, generation, revisionId, revision, headerKey, dataKey, digest, stored.length, actor.sub, now),
    DB.prepare(
      `update difficulty_tables set state = 'published', current_revision_id = ?1, next_revision = ?3 + 1, name = ?4,
         symbol = ?5, visibility = ?6, search_text = ?7, updated_at = ?8 where id = ?2 and ${published}`,
    ).bind(
      revisionId,
      tableId,
      revision,
      draft.name,
      draft.symbol,
      draft.visibility,
      tableSearchText(searchableSlug(row.id, row.slug), draft.name),
      now,
    ),
    auditStatement(
      c,
      actor,
      row.owner_publisher_id,
      'table.publish',
      tableId,
      { revisionId, revision, digest, entries: stored.length },
      'changes() > 0',
    ),
  ]);
  if (inserted!.meta.changes === 0) {
    await bucket.delete([headerKey, dataKey]);
    throw draftChanged();
  }
  return tableView(c, (await loadTableRow(c, 'id', tableId))!);
}

/** Takes a published table down: its URL stops answering. Publishing a new revision brings it back. */
export async function yankTable(c: AppContext, actor: Actor, tableId: string): Promise<TableView> {
  const row = await tableFor(c, actor, tableId, 'publish');
  if (row.state !== 'published') return tableView(c, row);
  const DB = c.env.DB;
  await DB.batch([
    DB.prepare(
      `update difficulty_tables set state = 'yanked', updated_at = ?2 where id = ?1 and state = 'published'`,
    ).bind(tableId, c.get('deps').now()),
    auditStatement(c, actor, row.owner_publisher_id, 'table.yank', tableId, {}, 'changes() > 0'),
  ]);
  return tableView(c, (await loadTableRow(c, 'id', tableId))!);
}

/**
 * Changes who reaches a table (section 3.3), published or not, and the visibility its next revision takes: public,
 * unlisted, or private to its owner's members, when its URL stops answering. Choosing the visibility it has changes
 * nothing.
 */
export async function changeTableVisibility(
  c: AppContext,
  actor: Actor,
  tableId: string,
  visibility: TableVisibility,
): Promise<TableView> {
  const row = await tableFor(c, actor, tableId, 'publish');
  if (row.visibility === visibility) return tableView(c, row);
  const DB = c.env.DB;
  await DB.batch([
    DB.prepare(`update difficulty_tables set visibility = ?2, updated_at = ?3 where id = ?1 and visibility <> ?2`).bind(
      tableId,
      visibility,
      c.get('deps').now(),
    ),
    auditStatement(
      c,
      actor,
      row.owner_publisher_id,
      'table.visibility',
      tableId,
      { from: row.visibility, to: visibility },
      'changes() > 0',
    ),
    // The draft's generation advances, so an edit form opened before the change cannot save its old visibility back.
    DB.prepare(
      `update difficulty_table_drafts set generation = generation + 1,
         metadata_json = json_set(metadata_json, '$.visibility', ?2) where table_id = ?1`,
    ).bind(tableId, visibility),
  ]);
  return tableView(c, (await loadTableRow(c, 'id', tableId))!);
}

export interface TableRevisionSummary {
  revision: number;
  digest: string;
  entries: number;
  publishedAt: string;
}

/** Every publication of a table, newest first, so editors and players can see how it changed. */
export async function listTableRevisions(c: AppContext, actor: Actor | null, tableId: string) {
  await loadTable(c, actor, tableId);
  const rows = await c.env.DB.prepare(
    `select revision, digest, entry_count, published_at from difficulty_table_revisions where table_id = ?
     order by revision desc`,
  )
    .bind(tableId)
    .all<{ revision: number; digest: string; entry_count: number; published_at: number }>();
  return rows.results.map((row): TableRevisionSummary => ({
    revision: row.revision,
    digest: row.digest,
    entries: row.entry_count,
    publishedAt: new Date(row.published_at).toISOString(),
  }));
}

/** The Releases among `releaseIds` that are listed now, for serving a table's data. */
export async function listedReleases(c: AppContext, releaseIds: readonly string[]): Promise<Set<string>> {
  if (releaseIds.length === 0) return new Set();
  const rows = await c.env.DB.prepare(
    `select r.id from releases r where r.id in (select value from json_each(?)) and ${LISTED_RELEASE}`,
  )
    .bind(JSON.stringify([...new Set(releaseIds)]))
    .all<{ id: string }>();
  return new Set(rows.results.map((row) => row.id));
}

/** A published table by slug, with the R2 keys of its current revision; 404 when nothing is served there. */
export async function loadServedTable(c: AppContext, slug: string) {
  const row = await loadTableRow(c, 'slug', slug);
  if (row === undefined || !isPubliclyReadable(row)) throw notFound('The difficulty table');
  return { table: tableView(c, row), headerKey: row.header_key!, dataKey: row.data_key!, digest: row.digest! };
}

/**
 * The Account's tables (the Publishers it may author for), newest first, for the author pages; only those of
 * `publisherId` when given.
 */
export async function listMyTables(c: AppContext, actor: Actor, publisherId?: string): Promise<TableView[]> {
  const rows = await c.env.DB.prepare(
    `${TABLE_SELECT} where p.status = 'active' and (
       exists (select 1 from artists a where a.publisher_id = t.owner_publisher_id and a.account_sub = ?1)
       or exists (select 1 from team_members m where m.team_id = t.owner_publisher_id
         and m.account_sub = ?1))
       and (?2 is null or t.owner_publisher_id = ?2)
     order by t.created_at desc, t.id desc limit 200`,
  )
    .bind(actor.sub, publisherId ?? null)
    .all<TableRow>();
  return rows.results.map((row) => tableView(c, row));
}

/**
 * The charts of a listed Release as entries at `level`, titled as the chart says (with its subtitle) or as its Track;
 * 404 when the Release is not published publicly.
 */
export async function releaseEntries(c: AppContext, releaseId: string, level: string): Promise<TableEntry[]> {
  const rows = await c.env.DB.prepare(
    `select cr.md5, cr.sha256, cr.metadata_json, t.title as track_title, t.artist as track_artist from releases r
       join distributions d on d.id = r.distribution_id join tracks t on t.id = d.track_id
       join release_charts rc on rc.release_id = r.id join chart_revisions cr on cr.id = rc.chart_revision_id
     where r.id = ? and ${LISTED_RELEASE} order by rc.source_path`,
  )
    .bind(releaseId)
    .all<{ md5: string; sha256: string; metadata_json: string; track_title: string; track_artist: string }>();
  if (rows.results.length === 0) throw notFound('The Release');
  return rows.results.map((row) => {
    const metadata = JSON.parse(row.metadata_json) as { title?: string; subtitle?: string; artist?: string };
    const title = [metadata.title || row.track_title, metadata.subtitle].filter(Boolean).join(' ');
    return {
      md5: row.md5,
      sha256: row.sha256,
      level,
      title: title.slice(0, 300),
      artist: (metadata.artist || row.track_artist).slice(0, 300),
      releaseId,
    };
  });
}
