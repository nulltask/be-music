import { rightsSchema, REGISTRY_LIMITS } from '@be-music/registry-schema';
import { and, desc, eq } from 'drizzle-orm';
import * as v from 'valibot';
import { MAX_PACKAGE_ENTRIES } from '../packages/rules.ts';
import { auditRecord, auditStatement } from '../audit.ts';
import { toStatement } from '../d1.ts';
import { newId, type Actor, type AppContext, type RegistryData } from '../context.ts';
import { runChange } from '../db/change.ts';
import type { Row } from '../db/rows.ts';
import {
  ADD_ON_POLICIES,
  distributions,
  drafts,
  jobs,
  RELEASE_VISIBILITIES,
  type DraftState,
  type ReleaseVisibility,
} from '../db/schema.ts';
import { hasControlCharacter } from '../http/body.ts';
import { notFound, Problem, type ProblemCode } from '../http/problem.ts';
import type { PublisherView } from '../publishers/publishers.ts';
import { publisherAllows, requirePublisher, type DraftAction } from './access.ts';
import {
  draftRightsRecords,
  latestRightsDeclaration,
  makeRightsDeclaration,
  missingRightsUses,
  termsVersionOf,
  type RightsDeclarationInput,
  type RightsDeclarationView,
  type RightsUse,
} from './rights-model.ts';

const shortTextSchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1),
  v.maxLength(REGISTRY_LIMITS.shortText),
  v.check((value) => !hasControlCharacter(value), 'No control characters.'),
);

/** What the author sets on a draft before the scan fills in the rest: the track's names and the rights granted. */
export const draftConfigSchema = v.strictObject({
  track: v.optional(
    v.strictObject({
      title: v.optional(shortTextSchema),
      artist: v.optional(shortTextSchema),
      genre: v.optional(shortTextSchema),
    }),
  ),
  rights: v.optional(v.strictObject(rightsSchema.entries)),
  releaseVisibility: v.optional(v.picklist(RELEASE_VISIBILITIES)),
  publicPackageAllowed: v.optional(v.boolean()),
  /** Whether the track takes add-on charts from others, applied to the track when the draft is published. */
  addOnPolicy: v.optional(v.picklist(ADD_ON_POLICIES)),
});
export type DraftConfig = v.InferOutput<typeof draftConfigSchema>;

/** Consent to publish this generation with the settings the account submitted. */
export type StoredDraftConfig = DraftConfig & {
  publication?: {
    accountSub: string;
    generation: number;
    /** The problem that ended it; the author has to send the registration again. */
    blocked?: ProblemCode;
    /** The held Releases it waits for a moderator to decide on (`src/releases/holds.ts`). */
    heldBy?: string[];
  };
};

export const draftCreateSchema = v.strictObject({
  publisherId: v.pipe(v.string(), v.uuid()),
  /** The Distribution a new Release of which the draft becomes; it must belong to the Publisher. */
  distributionId: v.optional(v.pipe(v.string(), v.uuid())),
  /** The Package of the same Publisher that the Release joins once the draft is published. */
  packageId: v.optional(v.pipe(v.string(), v.uuid())),
  config: v.optional(draftConfigSchema),
});

/** States whose files or settings can no longer change: a new draft and release carry later changes. */
export const FINAL_DRAFT_STATES: ReadonlySet<DraftState> = new Set(['PUBLISHED', 'YANKED']);

export interface DraftView {
  id: string;
  publisher: PublisherView;
  /** The Distribution the draft publishes to: set for an update, and once a new registration is published. */
  distributionId: string | null;
  /** The Package the published Release joins, for a draft started from one. */
  package: DraftPackage | null;
  addOnReleaseId: string | null;
  state: DraftState;
  generation: number;
  config: DraftConfig;
  createdAt: string;
  updatedAt: string;
  /** When the registration was archived; null while the author's list shows it. */
  archivedAt: string | null;
  latestJob: { id: string; kind: string; state: string; generation: number } | null;
  /** The latest rights declaration, the terms version a new one is made under, and the uses still undeclared. */
  rights: {
    declaration: RightsDeclarationView | null;
    termsVersion: string;
    missingUses: RightsUse[];
  };
}

export type DraftRow = typeof drafts.$inferSelect;

export interface DraftPackage {
  id: string;
  slug: string;
  title: string;
}

async function draftPackage(c: RegistryData, packageId: string) {
  return c.env.DB.prepare(
    `select c.id, c.slug, c.title, c.owner_publisher_id, c.state,
      coalesce(json_extract(cd.metadata_json, '$.visibility'), c.visibility) as draft_visibility,
      (select count(*) from package_draft_entries e where e.package_id = c.id) as entries
     from packages c left join package_drafts cd on cd.package_id = c.id where c.id = ?`,
  )
    .bind(packageId)
    .first<
      Row<'packages', 'id' | 'slug' | 'title' | 'owner_publisher_id' | 'state'> & {
        draft_visibility: string;
        entries: number;
      }
    >();
}

/** The release visibilities a Package lists: a public one only public releases, an unlisted one unlisted too. */
export function packageReleaseVisibilities(packageVisibility: string): readonly ReleaseVisibility[] {
  return packageVisibility === 'public' ? ['public'] : ['public', 'unlisted'];
}

export async function checkDraftPackage(
  c: RegistryData,
  publisherId: string,
  packageId: string,
  releaseVisibility?: ReleaseVisibility,
): Promise<void> {
  const pkg = await draftPackage(c, packageId);
  if (pkg?.owner_publisher_id !== publisherId || pkg.state === 'yanked') {
    throw new Problem(422, 'invalid-body', 'This draft cannot join that Package.', [
      { path: 'packageId', message: 'Choose a Package from this publisher.' },
    ]);
  }
  if (releaseVisibility !== undefined && pkg.entries >= MAX_PACKAGE_ENTRIES) {
    throw new Problem(422, 'invalid-body', 'The Package is full.', [
      { path: 'packageId', message: 'Choose a Package with room for another release.' },
    ]);
  }
  if (
    releaseVisibility !== undefined &&
    !packageReleaseVisibilities(pkg.draft_visibility).includes(releaseVisibility)
  ) {
    throw new Problem(422, 'invalid-body', 'The release visibility does not allow listing in this Package.', [
      { path: 'releaseVisibility', message: 'Choose a visibility this Package can list.' },
    ]);
  }
}

export interface RegistrationSettings {
  config: DraftConfig;
  packageId: string | null;
  declaration: RightsDeclarationInput;
  publishAfterPrepare: boolean;
}

/**
 * The draft and its Publisher, if the actor may do `action` for that Publisher. Anyone else gets 404, so a draft's
 * existence never leaks (AC-13).
 */
export async function loadDraftFor(
  c: RegistryData,
  actor: Actor,
  draftId: string,
  action: DraftAction = 'author',
): Promise<{ draft: DraftRow; publisher: PublisherView }> {
  const draft = await c.get('db').query.drafts.findFirst({ where: eq(drafts.id, draftId) });
  const publisher = draft === undefined ? undefined : await publisherAllows(c, actor, draft.publisherId, action);
  if (draft === undefined || publisher === undefined) throw notFound('The draft');
  return { draft, publisher };
}

export async function draftView(c: AppContext, draft: DraftRow, publisher: PublisherView): Promise<DraftView> {
  const [job] = await c
    .get('db')
    .select({ id: jobs.id, kind: jobs.kind, state: jobs.state, generation: jobs.generation })
    .from(jobs)
    .where(eq(jobs.draftId, draft.id))
    .orderBy(desc(jobs.createdAt), desc(jobs.id))
    .limit(1);
  const { publication: _publication, ...config } = JSON.parse(draft.configJSON) as StoredDraftConfig;
  const [declaration, pkg] = await Promise.all([
    latestRightsDeclaration(c, draft.id),
    draft.packageId === null ? null : draftPackage(c, draft.packageId),
  ]);
  return {
    id: draft.id,
    publisher,
    distributionId: draft.distributionId,
    package: pkg === null ? null : { id: pkg.id, slug: pkg.slug, title: pkg.title },
    addOnReleaseId: draft.addOnReleaseId,
    state: draft.state,
    generation: draft.generation,
    config,
    createdAt: new Date(draft.createdAt).toISOString(),
    updatedAt: new Date(draft.updatedAt).toISOString(),
    archivedAt: draft.archivedAt === null ? null : new Date(draft.archivedAt).toISOString(),
    latestJob: job ?? null,
    rights: {
      declaration,
      termsVersion: termsVersionOf(c),
      missingUses: missingRightsUses(declaration, config.rights),
    },
  };
}

/** The strong ETag of a draft generation, for `If-Match`. */
export const draftETag = (generation: number) => `"${generation}"`;

/** How many drafts one Account may start in {@link DRAFT_QUOTA_WINDOW_MS} (docs/registry-operations.md section 5). */
export const DRAFT_QUOTA = 100;
export const DRAFT_QUOTA_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Throws 429 `draft-quota` when the Account started {@link DRAFT_QUOTA} drafts in the last day. The audit trail keeps
 * every start, so a deleted draft counts as one that is still open does, until a day after it was started.
 */
async function assertDraftQuota(c: AppContext, actor: Actor, now: number): Promise<void> {
  const row = await c.env.DB.prepare(
    // The action is part of the text: SQLite uses the partial index for a constant only.
    `select count(*) as started from audit_events where actor_sub = ?1 and action = 'draft.create' and created_at > ?2`,
  )
    .bind(actor.sub, now - DRAFT_QUOTA_WINDOW_MS)
    .first<{ started: number }>();
  if ((row?.started ?? 0) >= DRAFT_QUOTA) {
    throw new Problem(429, 'draft-quota', `An Account can start ${DRAFT_QUOTA} drafts a day; try again later.`);
  }
}

// Only the author page resumes an existing update. The API can still create independent drafts.
const ACTIVE_UPDATE = `select id from drafts where publisher_id = ?1 and distribution_id = ?2
  and archived_at is null and state not in ('PUBLISHED', 'YANKED') order by updated_at desc, id desc limit 1`;

export async function activeUpdateId(c: AppContext, publisherId: string, distributionId: string) {
  return c.env.DB.prepare(ACTIVE_UPDATE).bind(publisherId, distributionId).first<string>('id');
}

export async function createDraft(
  c: AppContext,
  actor: Actor,
  input: v.InferOutput<typeof draftCreateSchema>,
  addOnReleaseId: string | null = null,
  options: { resumeUpdate?: boolean } = {},
): Promise<DraftView> {
  const publisher = await requirePublisher(c, actor, input.publisherId, 'author');
  const db = c.get('db');
  let mainReleaseId = addOnReleaseId;
  if (input.distributionId !== undefined) {
    const distribution = await db.query.distributions.findFirst({
      where: eq(distributions.id, input.distributionId),
    });
    if (distribution?.publisherId !== publisher.id) throw notFound('The distribution');
    if (options.resumeUpdate) {
      const existing = await activeUpdateId(c, publisher.id, input.distributionId);
      if (existing) return draftView(c, (await loadDraftFor(c, actor, existing)).draft, publisher);
    }
    const previous = await c.env.DB.prepare(
      `select d.add_on_release_id from releases r join drafts d on d.id = r.draft_id
       where r.distribution_id = ? order by r.revision desc limit 1`,
    )
      .bind(input.distributionId)
      .first<Row<'drafts', 'add_on_release_id'>>();
    mainReleaseId = previous?.add_on_release_id ?? mainReleaseId;
  }
  if (input.packageId !== undefined) {
    const pkg = await draftPackage(c, input.packageId);
    if (pkg?.owner_publisher_id !== publisher.id) throw notFound('The Package');
    if (pkg.state === 'yanked') {
      throw new Problem(409, 'invalid-state', 'The Package is taken down; nothing can join it.');
    }
  }
  const now = c.get('deps').now();
  await assertDraftQuota(c, actor, now);
  const id = newId(c);
  const row: DraftRow = {
    id,
    publisherId: publisher.id,
    distributionId: input.distributionId ?? null,
    packageId: input.packageId ?? null,
    addOnReleaseId: mainReleaseId,
    addOnReviewGeneration: null,
    addOnReview: null,
    createdByAccountSub: actor.sub,
    generation: 1,
    state: 'DRAFT',
    configJSON: JSON.stringify(input.config ?? {}),
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    waitedAt: null,
  };
  const audit = { actorSub: actor.sub, publisherId: publisher.id, action: 'draft.create', targetId: id };
  if (options.resumeUpdate && row.distributionId !== null) {
    // A second tab may have started an update since the lookup. Check again in the same write as the insert.
    const inserted = await runChange(c.env.DB, {
      change:
        c.env.DB.prepare(`insert into drafts (publisher_id, distribution_id, id, created_by_account_sub, add_on_release_id, config_json, created_at, updated_at)
        select ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7 where not exists (${ACTIVE_UPDATE})`).bind(
          publisher.id,
          row.distributionId,
          id,
          actor.sub,
          mainReleaseId,
          row.configJSON,
          now,
        ),
      records: [auditRecord(c, audit)],
    });
    if (!inserted) {
      const existing = await activeUpdateId(c, publisher.id, row.distributionId);
      if (!existing) throw new Problem(409, 'invalid-state', 'The update changed. Reload the track and try again.');
      return draftView(c, (await loadDraftFor(c, actor, existing)).draft, publisher);
    }
  } else {
    await db.batch([db.insert(drafts).values(row), auditStatement(c, audit)]);
  }
  return draftView(c, row, publisher);
}

/**
 * The generation `If-Match` names; a draft edit without one is 428. The weak form (`W/"3"`) names the same
 * generation: a proxy that compresses the response weakens the ETag on its way to the client, which sends it back as
 * it arrived.
 */
export function requireIfMatch(header: string | undefined): number {
  const match = header === undefined ? null : /^(?:W\/)?"(\d{1,15})"$/.exec(header.trim());
  if (match === null) {
    throw new Problem(428, 'precondition-required', 'Send If-Match with the draft ETag you edited.');
  }
  return Number(match[1]);
}

/** States a queued or running job holds the draft in: its files cannot change until the job finishes or is cancelled. */
export const JOB_HELD_DRAFT_STATES: ReadonlySet<DraftState> = new Set(['UPLOADED', 'SCANNING', 'PREPARING']);

/** States a queued or running scan holds the draft in: its settings can change, at the same generation. */
export const SCANNING_DRAFT_STATES: ReadonlySet<DraftState> = new Set(['UPLOADED', 'SCANNING']);

/** A value as JSON with its object keys sorted, so two settings compare by content. */
function canonicalJSON(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).filter(([, item]) => item !== undefined);
    entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJSON(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * Whether the edit from `before` to `after` changes what a preparation reads: the track information and the rights.
 * The visibility and the Package permission apply when the draft is published.
 */
export function changesPreparation(before: DraftConfig, after: DraftConfig): boolean {
  return (
    canonicalJSON(before.track ?? {}) !== canonicalJSON(after.track ?? {}) ||
    canonicalJSON(before.rights ?? {}) !== canonicalJSON(after.rights ?? {})
  );
}

/**
 * Replaces the given parts of the draft's settings. The edit is checked against the generation in `If-Match` and
 * advances it, so what was prepared from the old settings goes stale: a READY draft goes back to SCANNED, and so does
 * one whose preparation failed or was cancelled, since its scan still describes its files. A scan that failed or was
 * cancelled moves to the new generation with the files it reads, so it can still be retried.
 *
 * While the files are scanned (UPLOADED or SCANNING) the edit keeps the generation and the state: a scan reads only the
 * files, so its result still holds, and the author can send the registration without waiting for it. So does an edit
 * of a READY draft that leaves the track information and the rights as they were: the preparation reads only those,
 * so it still holds, and the visibility or the consent to publish can change without preparing the draft again. The scan merges
 * its track information into the settings as they are when it finishes. While a preparation is queued or running the
 * settings cannot change (409): it reads them, and the edit would leave the draft PREPARING with no job to move it.
 */
export async function updateDraftConfig(
  c: AppContext,
  actor: Actor,
  draftId: string,
  expectedGeneration: number,
  patch: DraftConfig,
  registration?: Omit<RegistrationSettings, 'config'>,
  retriesWhileScanning = 2,
): Promise<DraftView> {
  const { draft, publisher } = await loadDraftFor(c, actor, draftId);
  if (FINAL_DRAFT_STATES.has(draft.state)) {
    throw new Problem(409, 'invalid-state', `A ${draft.state} draft cannot change; start a new draft.`);
  }
  if (draft.generation !== expectedGeneration) throw generationMismatch();
  if (draft.state === 'PREPARING') {
    throw new Problem(
      409,
      'invalid-state',
      `The settings cannot change while the draft is ${draft.state}; wait for the job to finish, or cancel it.`,
    );
  }
  const scanning = SCANNING_DRAFT_STATES.has(draft.state);
  if (registration?.packageId != null) {
    await checkDraftPackage(c, draft.publisherId, registration.packageId, patch.releaseVisibility);
  }
  const declaration =
    registration === undefined ? undefined : makeRightsDeclaration(c, actor, draft, registration.declaration);
  const db = c.get('db');
  // FAILED and CANCELLED say a job stopped, not which: the latest job tells a preparation from a scan.
  const [stopped] =
    draft.state === 'FAILED' || draft.state === 'CANCELLED'
      ? await db
          .select({ id: jobs.id, kind: jobs.kind })
          .from(jobs)
          .where(eq(jobs.draftId, draftId))
          .orderBy(desc(jobs.createdAt), desc(jobs.id))
          .limit(1)
      : [];
  const saved = JSON.parse(draft.configJSON) as StoredDraftConfig;
  const config: StoredDraftConfig = { ...saved, ...patch };
  delete config.publication;
  const keepsGeneration = scanning || (draft.state === 'READY' && !changesPreparation(saved, config));
  if (registration?.publishAfterPrepare) {
    config.publication = {
      accountSub: actor.sub,
      generation: keepsGeneration ? draft.generation : draft.generation + 1,
    };
  }
  const next: DraftRow = {
    ...draft,
    packageId: registration === undefined ? draft.packageId : registration.packageId,
    configJSON: JSON.stringify(config),
    generation: keepsGeneration ? draft.generation : draft.generation + 1,
    state: (draft.state === 'READY' && !keepsGeneration) || stopped?.kind === 'prepare' ? 'SCANNED' : draft.state,
    updatedAt: c.get('deps').now(),
  };
  const DB = c.env.DB;
  const moved = `exists (select 1 from drafts where id = ?1 and generation = ?3)`;
  const updated = await runChange(DB, {
    change: toStatement(
      c,
      db
        .update(drafts)
        .set({
          packageId: next.packageId,
          configJSON: next.configJSON,
          generation: next.generation,
          state: next.state,
          updatedAt: next.updatedAt,
        })
        .where(and(eq(drafts.id, draftId), eq(drafts.generation, expectedGeneration), eq(drafts.state, draft.state))),
    ),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: draft.publisherId,
        action: 'draft.update',
        targetId: draftId,
        detail: { generation: next.generation, fields: Object.keys(patch) },
      }),
      ...(declaration === undefined ? [] : draftRightsRecords(c, declaration)),
    ],
    // The stopped scan and the inventory it reads follow the draft to its new generation, or a retry would be refused
    // as a job of an older generation and the draft could only leave FAILED or CANCELLED by uploading again.
    after:
      stopped?.kind === 'scan'
        ? [
            DB.prepare(
              `update jobs set generation = ?3
             where id = ?4 and draft_id = ?1 and generation = ?2 and state in ('failed', 'cancelled') and ${moved}`,
            ).bind(draftId, expectedGeneration, next.generation, stopped.id),
            DB.prepare(
              `update upload_inventory set generation = ?3
             where draft_id = ?1 and generation = ?2 and ${moved}
               and exists (select 1 from jobs where id = ?4 and generation = ?3)`,
            ).bind(draftId, expectedGeneration, next.generation, stopped.id),
          ]
        : [],
  });
  if (!updated) {
    // The scan started or finished between the read and the update: the draft is at the same generation in its next
    // state, so the edit is read again from there. A READY draft does not move without a new generation.
    if (scanning && retriesWhileScanning > 0) {
      return updateDraftConfig(c, actor, draftId, expectedGeneration, patch, registration, retriesWhileScanning - 1);
    }
    throw generationMismatch();
  }
  return draftView(c, next, publisher);
}

export const generationMismatch = () =>
  new Problem(409, 'generation-mismatch', 'The draft changed since you read it; read it again and retry.');
