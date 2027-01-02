import * as v from 'valibot';
import { searchTextCondition, searchTotal } from '../browse/search-text.ts';
import { outboxRecord } from '../catalogs/events.ts';
import { auditRecord, auditStatement } from '../audit.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
import { toStatement } from '../d1.ts';
import { runChange } from '../db/change.ts';
import type { Cell, Row } from '../db/rows.ts';
import { PACKAGE_VISIBILITIES, type PackageState, type PackageVisibility } from '../db/schema.ts';
import { publisherAllows, requirePublisher } from '../drafts/access.ts';
import { notFound, Problem, type ProblemIssue } from '../http/problem.ts';
import { searchableSlug, teamSlugSchema } from '../publishers/teams.ts';
import { DEFAULT_PAGE_SIZE, isUniqueViolation, type SearchQuery } from '../publishers/publishers.ts';
import { releaseManifestURL } from '../releases/publish.ts';
import {
  packageSearchText,
  editionDigest,
  entryAllowed,
  MAX_PACKAGE_ENTRIES,
  type PackageEntryInput,
} from './rules.ts';

export { MAX_PACKAGE_ENTRIES } from './rules.ts';

const titleSchema = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200));
const descriptionSchema = v.pipe(v.string(), v.trim(), v.maxLength(2000));
const idSchema = v.pipe(v.string(), v.uuid());

export const packageCreateSchema = v.strictObject({
  ownerPublisherId: idSchema,
  /** Optional: the new Package's ID stands in for it. */
  slug: v.optional(teamSlugSchema),
  title: titleSchema,
  description: v.optional(descriptionSchema),
  visibility: v.optional(v.picklist(PACKAGE_VISIBILITIES)),
});

const entrySchema = v.strictObject({
  releaseId: idSchema,
  chartIds: v.optional(
    v.pipe(
      v.array(idSchema),
      v.minLength(1),
      v.maxLength(1024),
      v.check((ids) => new Set(ids).size === ids.length, 'A chart is selected twice.'),
    ),
  ),
});

export const packageDraftPatchSchema = v.strictObject({
  title: v.optional(titleSchema),
  description: v.optional(descriptionSchema),
  visibility: v.optional(v.picklist(PACKAGE_VISIBILITIES)),
  entries: v.optional(
    v.pipe(
      v.array(entrySchema),
      v.maxLength(MAX_PACKAGE_ENTRIES),
      v.check(
        (entries) => new Set(entries.map((entry) => entry.releaseId)).size === entries.length,
        'A Release is in the Package twice.',
      ),
    ),
  ),
});
export type PackageDraftPatch = v.InferOutput<typeof packageDraftPatchSchema>;

export type PackageRow = Row<
  'packages',
  | 'id'
  | 'owner_publisher_id'
  | 'slug'
  | 'title'
  | 'description'
  | 'visibility'
  | 'state'
  | 'current_edition_id'
  | 'next_revision'
  | 'created_at'
  | 'updated_at'
> & {
  owner_kind: Cell<'publishers', 'kind'>;
  owner_slug: Cell<'publishers', 'slug'>;
  owner_name: Cell<'publishers', 'display_name'>;
  owner_status: Cell<'publishers', 'status'>;
  edition_revision: Cell<'package_editions', 'revision'> | null;
  edition_digest: Cell<'package_editions', 'digest'> | null;
  edition_published_at: Cell<'package_editions', 'published_at'> | null;
};

export interface PackageView {
  id: string;
  slug: string;
  title: string;
  description: string;
  visibility: PackageVisibility;
  state: PackageState;
  owner: { id: string; kind: 'artist' | 'team'; slug: string; name: string };
  currentEdition: { id: string; revision: number; digest: string; publishedAt: string } | null;
  /** The native catalog of the latest Edition, and the Bemuse one, once an Edition is published. */
  catalogURL: string | null;
  bemuseURL: string | null;
  createdAt: string;
  updatedAt: string;
}

const registryOrigin = (c: AppContext) => c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin;

export const PACKAGE_SELECT = `select c.*, p.kind as owner_kind, p.slug as owner_slug, p.display_name as owner_name,
    p.status as owner_status, e.revision as edition_revision, e.digest as edition_digest,
    e.published_at as edition_published_at
  from packages c join publishers p on p.id = c.owner_publisher_id
    left join package_editions e on e.id = c.current_edition_id`;

async function loadPackageRow(c: AppContext, packageId: string): Promise<PackageRow | undefined> {
  const row = await c.env.DB.prepare(`${PACKAGE_SELECT} where c.id = ?`).bind(packageId).first<PackageRow>();
  return row ?? undefined;
}

/** Whether anyone may read the Package: published, by an active Publisher. */
export const isPubliclyReadable = (row: PackageRow) =>
  row.state === 'published' && row.visibility !== 'private' && row.owner_status === 'active';

export function packageView(c: AppContext, row: PackageRow): PackageView {
  const published = row.state === 'published' && row.current_edition_id !== null;
  const origin = registryOrigin(c);
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    visibility: row.visibility,
    state: row.state,
    owner: { id: row.owner_publisher_id, kind: row.owner_kind, slug: row.owner_slug, name: row.owner_name },
    currentEdition:
      row.current_edition_id === null
        ? null
        : {
            id: row.current_edition_id,
            revision: row.edition_revision!,
            digest: row.edition_digest!,
            publishedAt: new Date(row.edition_published_at!).toISOString(),
          },
    catalogURL: published ? `${origin}/v0/catalogs/package/${row.id}` : null,
    bemuseURL: published ? `${origin}/bemuse/packages/${row.id}/index.json` : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

/**
 * The Package and its owner, if the actor may `action` it (docs/registry-spec.md section 3.4): every member
 * creates and edits, owners, admins and the Artist publish and take down. Anyone else gets 404 for a Package they
 * cannot read and 403 otherwise.
 */
async function packageFor(c: AppContext, actor: Actor, packageId: string, action: 'author' | 'publish') {
  const row = await loadPackageRow(c, packageId);
  if (row === undefined) throw notFound('The Package');
  const publisher = await publisherAllows(c, actor, row.owner_publisher_id, action);
  if (publisher !== undefined) return row;
  if (!isPubliclyReadable(row) && (await publisherAllows(c, actor, row.owner_publisher_id, 'author')) === undefined) {
    throw notFound('The Package');
  }
  throw new Problem(403, 'forbidden', 'You cannot change this Package.');
}

/**
 * Creates a Package whose draft holds `entries`, none unless given; nothing is listed until its first Edition. The
 * entries are checked as an edit's are, and one the Package may not list leaves nothing created.
 */
export async function createPackage(
  c: AppContext,
  actor: Actor,
  input: v.InferOutput<typeof packageCreateSchema>,
  entries: readonly PackageEntryInput[] = [],
): Promise<PackageView> {
  const publisher = await requirePublisher(c, actor, input.ownerPublisherId, 'author');
  const id = newId(c);
  const slug = input.slug ?? id;
  const now = c.get('deps').now();
  const visibility = input.visibility ?? 'public';
  const description = input.description ?? '';
  const issues = await entryIssues(c, { id, ownerPublisherId: publisher.id, visibility }, entries);
  if (issues.length > 0) throw entriesRefused(issues);
  const DB = c.env.DB;
  try {
    await DB.batch([
      DB.prepare(
        `insert into packages (id, owner_publisher_id, slug, title, description, visibility, state,
           current_edition_id, next_revision, search_text, created_at, updated_at)
         values (?, ?, ?, ?, ?, ?, 'draft', null, 1, ?, ?, ?)`,
      ).bind(
        id,
        publisher.id,
        slug,
        input.title,
        description,
        visibility,
        packageSearchText(searchableSlug(id, slug), input.title),
        now,
        now,
      ),
      DB.prepare(
        `insert into package_drafts (package_id, generation, metadata_json, updated_by_account_sub, updated_at)
         values (?, 1, ?, ?, ?)`,
      ).bind(id, JSON.stringify({ title: input.title, description, visibility }), actor.sub, now),
      ...(entries.length === 0
        ? []
        : [
            DB.prepare(
              `insert into package_draft_entries (package_id, position, release_id, selected_chart_ids_json)
               select ?1, ${DRAFT_ENTRY_COLUMNS} from json_each(?2) j`,
            ).bind(id, draftEntriesJSON(entries)),
          ]),
      toStatement(
        c,
        auditStatement(c, {
          actorSub: actor.sub,
          publisherId: publisher.id,
          action: 'package.create',
          targetId: id,
          detail: { slug },
        }),
      ),
    ]);
  } catch (error) {
    if (isUniqueViolation(error)) throw new Problem(409, 'slug-taken', 'Another Package already uses this slug.');
    throw error;
  }
  return packageView(c, (await loadPackageRow(c, id))!);
}

/** A Package anyone may read, or that the actor may edit; 404 otherwise. */
export async function loadPackage(c: AppContext, actor: Actor | null, packageId: string) {
  const row = await loadPackageRow(c, packageId);
  const visible =
    row !== undefined &&
    (isPubliclyReadable(row) ||
      (actor !== null && (await publisherAllows(c, actor, row.owner_publisher_id, 'author')) !== undefined));
  if (!visible) throw notFound('The Package');
  return packageView(c, row);
}

/** A page of public, published Packages whose slug and title hold every word of `q`, newest first (IDs are UUID v7). */
export async function searchPackages(
  c: AppContext,
  query: SearchQuery & { ownerPublisherId?: string },
  includeTotal = false,
) {
  const limit = query.limit ?? DEFAULT_PAGE_SIZE;
  const conditions = [`c.state = 'published'`, `c.visibility = 'public'`, `p.status = 'active'`];
  const params: string[] = [];
  const normalized = query.q === undefined ? '' : packageSearchText('', query.q);
  if (normalized !== '') {
    const search = searchTextCondition('c', 'packages_search', normalized);
    conditions.push(search.sql);
    params.push(...search.params);
  }
  if (query.ownerPublisherId !== undefined) {
    conditions.push('c.owner_publisher_id = ?');
    params.push(query.ownerPublisherId);
  }
  const matches = `${PACKAGE_SELECT} where ${conditions.join(' and ')}`;
  const page = query.cursor === undefined ? matches : `${matches} and c.id < ?`;
  const rows = await c.env.DB.prepare(`${page} order by c.id desc limit ${limit + 1}`)
    .bind(...(query.cursor === undefined ? params : [...params, query.cursor]))
    .all<PackageRow>();
  const items = rows.results.slice(0, limit);
  let pagination;
  if (includeTotal) {
    const total = await searchTotal(
      c.env.DB,
      matches,
      params,
      query.cursor === undefined ? rows.results.length : undefined,
      limit,
    );
    const pages = Math.max(1, Math.ceil(total / limit));
    let skipped = 0;
    let previousCursor: string | null = null;
    if (query.cursor !== undefined && pages > 1) {
      const preceding = `${matches} and c.id >= ?`;
      const values = [...params, query.cursor];
      skipped = await searchTotal(c.env.DB, preceding, values, undefined, limit);
      if (skipped > limit) {
        const before = await c.env.DB.prepare(`${preceding} order by c.id asc limit 1 offset ?`)
          .bind(...values, limit)
          .first<Row<'packages', 'id'>>();
        previousCursor = before?.id ?? null;
      }
    }
    pagination = { total, pages, page: Math.min(pages, Math.floor(skipped / limit) + 1), previousCursor };
  }
  return {
    ...pagination,
    items: items.map((row) => packageView(c, row)),
    nextCursor: rows.results.length > limit ? items.at(-1)!.id : null,
  };
}

interface DraftMetadata {
  title: string;
  description: string;
  visibility: PackageVisibility;
}

export interface PackageDraftView extends DraftMetadata {
  packageId: string;
  generation: number;
  entries: (PackageEntryInput & { position: number })[];
  updatedAt: string;
}

/** A Package's draft, whoever asks: the caller checks who may read it. */
export async function readDraft(c: AppContext, packageId: string): Promise<PackageDraftView> {
  const DB = c.env.DB;
  const draft = await DB.prepare(
    'select generation, metadata_json, updated_at from package_drafts where package_id = ?',
  )
    .bind(packageId)
    .first<Row<'package_drafts', 'generation' | 'metadata_json' | 'updated_at'>>();
  if (draft === null) throw notFound('The Package draft');
  const entries = await DB.prepare(
    `select position, release_id, selected_chart_ids_json from package_draft_entries where package_id = ?
     order by position`,
  )
    .bind(packageId)
    .all<Row<'package_draft_entries', 'position' | 'release_id' | 'selected_chart_ids_json'>>();
  return {
    packageId,
    generation: draft.generation,
    ...(JSON.parse(draft.metadata_json) as DraftMetadata),
    entries: entries.results.map((entry) => ({
      position: entry.position,
      releaseId: entry.release_id,
      chartIds: entry.selected_chart_ids_json === null ? null : (JSON.parse(entry.selected_chart_ids_json) as string[]),
    })),
    updatedAt: new Date(draft.updated_at).toISOString(),
  };
}

/** The draft of a Package the actor may edit. */
export async function loadPackageDraft(c: AppContext, actor: Actor, packageId: string) {
  await packageFor(c, actor, packageId, 'author');
  return readDraft(c, packageId);
}

/** A Publisher's Package and its draft, after the caller has checked that a moderator reads them. */
export async function packageOfPublisher(c: AppContext, publisherId: string, packageId: string) {
  const row = await loadPackageRow(c, packageId);
  if (row === undefined || row.owner_publisher_id !== publisherId) throw notFound('The Package');
  return { package: packageView(c, row), draft: await readDraft(c, packageId) };
}

/**
 * Why each entry cannot be in the Package as it would be: a Release it may not list (section 3.4) or a selected
 * chart the Release does not deliver. Empty when every entry is allowed.
 */
async function entryIssues(
  c: AppContext,
  pkg: { id: string; ownerPublisherId: string; visibility: PackageVisibility },
  entries: readonly PackageEntryInput[],
): Promise<ProblemIssue[]> {
  if (entries.length === 0) return [];
  const DB = c.env.DB;
  const ids = JSON.stringify(entries.map((entry) => entry.releaseId));
  const allowed = await DB.prepare(
    `select r.id from releases r where r.id in (select value from json_each(?1))
       and ${entryAllowed({ release: 'r', packageId: '?2', visibility: '?3', ownerPublisherId: '?4' })}`,
  )
    .bind(ids, pkg.id, pkg.visibility, pkg.ownerPublisherId)
    .all<Row<'releases', 'id'>>();
  const allowedIds = new Set(allowed.results.map((row) => row.id));
  const charts = await DB.prepare(
    `select rc.release_id, cr.chart_id from release_charts rc join chart_revisions cr on cr.id = rc.chart_revision_id
     where rc.release_id in (select value from json_each(?))`,
  )
    .bind(ids)
    .all<Row<'release_charts', 'release_id'> & Row<'chart_revisions', 'chart_id'>>();
  const chartsOf = new Map<string, Set<string>>();
  for (const row of charts.results) {
    chartsOf.set(row.release_id, (chartsOf.get(row.release_id) ?? new Set()).add(row.chart_id));
  }
  const issues: ProblemIssue[] = [];
  entries.forEach((entry, index) => {
    if (!allowedIds.has(entry.releaseId)) {
      issues.push({
        path: `/entries/${index}/releaseId`,
        message: 'This Release is not published, or its distributor has not allowed this Package to list it.',
      });
      return;
    }
    const delivered = chartsOf.get(entry.releaseId) ?? new Set<string>();
    entry.chartIds?.forEach((chartId, chartIndex) => {
      if (!delivered.has(chartId)) {
        issues.push({ path: `/entries/${index}/chartIds/${chartIndex}`, message: 'The Release has no such chart.' });
      }
    });
  });
  return issues;
}

const entriesRefused = (issues: ProblemIssue[]) =>
  new Problem(409, 'entry-not-allowed', 'The Package cannot list some of these entries.', issues);

/** The position, Release and charts of a draft's entries, from `draftEntriesJSON` read as `json_each(…) j`. */
const DRAFT_ENTRY_COLUMNS = `cast(j.key as integer), json_extract(j.value, '$.releaseId'), json_extract(j.value, '$.chartIds')`;

const draftEntriesJSON = (entries: readonly PackageEntryInput[]) =>
  JSON.stringify(
    entries.map(({ releaseId, chartIds }) => ({
      releaseId,
      chartIds: chartIds === null ? null : JSON.stringify(chartIds),
    })),
  );

const draftChanged = () =>
  new Problem(409, 'generation-mismatch', 'The Package changed since you read it; read it again and retry.');

/**
 * Edits the draft of a Package against the generation in `If-Match` (section 3.4): its title, description,
 * visibility and ordered entries. The entries are checked as they would be published, and the next Edition checks
 * them again. Every statement runs only if the draft is still at the expected generation, the last one advancing it,
 * so of two edits racing only one applies.
 */
export async function updatePackageDraft(
  c: AppContext,
  actor: Actor,
  packageId: string,
  generation: number,
  patch: PackageDraftPatch,
): Promise<PackageDraftView> {
  const row = await packageFor(c, actor, packageId, 'author');
  const draft = await readDraft(c, packageId);
  if (draft.generation !== generation) throw draftChanged();
  const metadata: DraftMetadata = {
    title: patch.title ?? draft.title,
    description: patch.description ?? draft.description,
    visibility: patch.visibility ?? draft.visibility,
  };
  const entries: PackageEntryInput[] =
    patch.entries?.map((entry) => ({ releaseId: entry.releaseId, chartIds: entry.chartIds ?? null })) ??
    draft.entries.map(({ releaseId, chartIds }) => ({ releaseId, chartIds }));
  const issues = await entryIssues(
    c,
    { id: packageId, ownerPublisherId: row.owner_publisher_id, visibility: metadata.visibility },
    entries,
  );
  if (issues.length > 0) {
    throw entriesRefused(issues);
  }
  const now = c.get('deps').now();
  const DB = c.env.DB;
  const unchanged = `exists (select 1 from package_drafts where package_id = ?1 and generation = ?2)`;
  const replaceEntries: D1PreparedStatement[] = [];
  if (patch.entries !== undefined) {
    replaceEntries.push(
      DB.prepare(`delete from package_draft_entries where package_id = ?1 and ${unchanged}`).bind(
        packageId,
        generation,
      ),
      DB.prepare(
        `insert into package_draft_entries (package_id, position, release_id, selected_chart_ids_json)
         select ?1, ${DRAFT_ENTRY_COLUMNS} from json_each(?3) j where ${unchanged}`,
      ).bind(packageId, generation, draftEntriesJSON(entries)),
    );
  }
  const updated = await runChange(DB, {
    before: replaceEntries,
    change: DB.prepare(
      `update package_drafts set generation = ?2 + 1, metadata_json = ?3, updated_by_account_sub = ?4,
         updated_at = ?5 where package_id = ?1 and generation = ?2`,
    ).bind(packageId, generation, JSON.stringify(metadata), actor.sub, now),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: row.owner_publisher_id,
        action: 'package.draft.update',
        targetId: packageId,
        detail: { generation: generation + 1, fields: Object.keys(patch) },
      }),
    ],
  });
  if (!updated) throw draftChanged();
  return readDraft(c, packageId);
}

/**
 * Publishes the draft as the Package's next Edition (section 3.4). One D1 batch inserts the Edition only if the
 * draft is still at the generation the author saw, the revision is still free, and every entry is still allowed;
 * the entries, the Package's published metadata, an outbox event and an audit event follow only if it did.
 */
export async function publishPackage(
  c: AppContext,
  actor: Actor,
  packageId: string,
  generation: number,
): Promise<PackageView> {
  const row = await packageFor(c, actor, packageId, 'publish');
  const draft = await readDraft(c, packageId);
  if (draft.generation !== generation) throw draftChanged();
  if (draft.entries.length === 0) {
    throw new Problem(409, 'invalid-state', 'Add at least one Release before publishing the Package.');
  }
  const scope = { id: packageId, ownerPublisherId: row.owner_publisher_id, visibility: draft.visibility };
  const issues = await entryIssues(c, scope, draft.entries);
  if (issues.length > 0) {
    throw new Problem(409, 'entry-not-allowed', 'The Package can no longer list some of its entries.', issues);
  }
  const editionId = newId(c);
  const revision = row.next_revision;
  const now = c.get('deps').now();
  const digest = editionDigest({ packageId, revision, title: draft.title, entries: draft.entries });
  const DB = c.env.DB;
  const allowed = entryAllowed({ release: 'r', packageId: '?1', visibility: '?6', ownerPublisherId: '?7' });
  const edition = `exists (select 1 from package_editions where id = ?1)`;
  const inserted = await runChange(DB, {
    change: DB.prepare(
      `insert into package_editions (id, package_id, revision, title, digest, published_by_account_sub,
         published_at)
       select ?3, ?1, ?4, ?5, ?8, ?9, ?10
       where exists (select 1 from package_drafts where package_id = ?1 and generation = ?2)
         and exists (select 1 from packages where id = ?1 and next_revision = ?4 and owner_publisher_id = ?7)
         and (select count(*) from package_draft_entries de join releases r on r.id = de.release_id
              where de.package_id = ?1 and ${allowed}) = ?11`,
    ).bind(
      packageId,
      generation,
      editionId,
      revision,
      draft.title,
      draft.visibility,
      row.owner_publisher_id,
      digest,
      actor.sub,
      now,
      draft.entries.length,
    ),
    records: [
      outboxRecord(c, 'package.published', { packageId, editionId, revision }),
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: row.owner_publisher_id,
        action: 'package.publish',
        targetId: packageId,
        detail: { editionId, revision, digest, entries: draft.entries.length },
      }),
    ],
    after: [
      DB.prepare(
        `insert into package_entries (edition_id, position, release_id, selected_chart_ids_json)
       select ?1, position, release_id, selected_chart_ids_json from package_draft_entries
       where package_id = ?2 and exists (select 1 from package_editions where id = ?1)`,
      ).bind(editionId, packageId),
      DB.prepare(
        `update packages set state = 'published', current_edition_id = ?1, next_revision = ?3 + 1, title = ?4,
         description = ?5, visibility = ?6, search_text = ?7, updated_at = ?8 where id = ?2 and ${edition}`,
      ).bind(
        editionId,
        packageId,
        revision,
        draft.title,
        draft.description,
        draft.visibility,
        packageSearchText(searchableSlug(row.id, row.slug), draft.title),
        now,
      ),
    ],
  });
  if (!inserted) throw draftChanged();
  return packageView(c, (await loadPackageRow(c, packageId))!);
}

/**
 * Takes a published Package down (section 3.4): its catalogs and Editions stop answering, and the Releases it
 * listed keep their own publication. Publishing a new Edition brings it back. Taking it down twice changes nothing.
 */
export async function yankPackage(c: AppContext, actor: Actor, packageId: string): Promise<PackageView> {
  const row = await packageFor(c, actor, packageId, 'publish');
  if (row.state !== 'published') return packageView(c, row);
  const DB = c.env.DB;
  const now = c.get('deps').now();
  await runChange(DB, {
    change: DB.prepare(
      `update packages set state = 'yanked', updated_at = ?2 where id = ?1 and state = 'published'`,
    ).bind(packageId, now),
    records: [
      outboxRecord(c, 'package.yanked', { packageId }),
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: row.owner_publisher_id,
        action: 'package.yank',
        targetId: packageId,
      }),
    ],
  });
  return packageView(c, (await loadPackageRow(c, packageId))!);
}

/**
 * Changes who reaches a Package (section 3.3), published or not, and the visibility its next Edition takes: public,
 * unlisted, or private to its owner's members. Its catalogs are built again (`package.visibility-changed`), as the
 * entries it may list depend on it. Choosing the visibility it has changes nothing.
 */
export async function changePackageVisibility(
  c: AppContext,
  actor: Actor,
  packageId: string,
  visibility: PackageVisibility,
): Promise<PackageView> {
  const row = await packageFor(c, actor, packageId, 'publish');
  if (row.visibility === visibility) return packageView(c, row);
  const DB = c.env.DB;
  const now = c.get('deps').now();
  await runChange(DB, {
    change: DB.prepare(`update packages set visibility = ?2, updated_at = ?3 where id = ?1 and visibility <> ?2`).bind(
      packageId,
      visibility,
      now,
    ),
    records: [
      outboxRecord(c, 'package.visibility-changed', { packageId, visibility }),
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: row.owner_publisher_id,
        action: 'package.visibility',
        targetId: packageId,
        detail: { from: row.visibility, to: visibility },
      }),
    ],
    after: [
      // The draft's generation advances, so an edit form opened before the change cannot save its old visibility back.
      DB.prepare(
        `update package_drafts set generation = generation + 1,
         metadata_json = json_set(metadata_json, '$.visibility', ?2) where package_id = ?1`,
      ).bind(packageId, visibility),
    ],
  });
  return packageView(c, (await loadPackageRow(c, packageId))!);
}

export interface EditionEntryView {
  position: number;
  releaseId: string;
  chartIds: string[] | null;
  /** Whether the entry is listed now: a takedown or a revoked permission hides it without changing the Edition. */
  available: boolean;
  distributionId?: string;
  revision?: number;
  manifestURL?: string;
  title?: string;
  artist?: string;
}

/**
 * A published Edition with the current permissions applied (section 3.4): its order and versions are fixed, and an
 * entry whose Release was taken down or whose permission was revoked shows as unavailable, with nothing but its place
 * and Release ID.
 */
export async function loadEdition(c: AppContext, packageId: string, revision: number) {
  const row = await loadPackageRow(c, packageId);
  if (row === undefined || !isPubliclyReadable(row)) throw notFound('The Package');
  const DB = c.env.DB;
  const edition = await DB.prepare(
    `select id, revision, title, digest, published_at from package_editions where package_id = ? and revision = ?`,
  )
    .bind(packageId, revision)
    .first<Row<'package_editions', 'id' | 'revision' | 'title' | 'digest' | 'published_at'>>();
  if (edition === null) throw notFound('The Edition');
  const allowed = entryAllowed({
    release: 'r',
    packageId: 'c.id',
    visibility: 'c.visibility',
    ownerPublisherId: 'c.owner_publisher_id',
  });
  const entries = await DB.prepare(
    `select e.position, e.release_id, e.selected_chart_ids_json, r.distribution_id, r.revision, t.title, t.artist,
       (${allowed}) as available
     from package_entries e join packages c on c.id = ?2 join releases r on r.id = e.release_id
       join distributions d on d.id = r.distribution_id join tracks t on t.id = d.track_id
     where e.edition_id = ?1 order by e.position`,
  )
    .bind(edition.id, packageId)
    .all<
      Row<'package_entries', 'position' | 'release_id' | 'selected_chart_ids_json'> &
        Row<'releases', 'distribution_id' | 'revision'> &
        Row<'tracks', 'title' | 'artist'> & { available: number }
    >();
  return {
    id: edition.id,
    packageId,
    revision: edition.revision,
    title: edition.title,
    digest: edition.digest,
    publishedAt: new Date(edition.published_at).toISOString(),
    entries: entries.results.map((entry): EditionEntryView => {
      const base = {
        position: entry.position,
        releaseId: entry.release_id,
        chartIds:
          entry.selected_chart_ids_json === null ? null : (JSON.parse(entry.selected_chart_ids_json) as string[]),
      };
      if (entry.available !== 1) return { ...base, available: false };
      return {
        ...base,
        available: true,
        distributionId: entry.distribution_id,
        revision: entry.revision,
        manifestURL: releaseManifestURL(c, entry.distribution_id, entry.revision),
        title: entry.title,
        artist: entry.artist,
      };
    }),
  };
}
