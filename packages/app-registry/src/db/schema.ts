import { sql } from 'drizzle-orm';
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/**
 * The Registry's D1 schema (docs/registry-spec.md section 8). IDs are UUID v7 as TEXT, times are Unix milliseconds as
 * INTEGER, JSON is TEXT stored after validation. Accounts live in another database, so an account is its OIDC `sub`
 * (`account_sub`) with no foreign key.
 */

export const PUBLISHER_KINDS = ['artist', 'organization'] as const;
export type PublisherKind = (typeof PUBLISHER_KINDS)[number];

export const PUBLISHER_STATUSES = ['active', 'suspended'] as const;

export const ORGANIZATION_ROLES = ['owner', 'admin', 'editor'] as const;
export type OrganizationRole = (typeof ORGANIZATION_ROLES)[number];

export const INVITATION_STATUSES = ['pending', 'accepted', 'revoked'] as const;

const inList = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '));

/** The publishing identity Artists and Organizations share; its kind matches the row in the subtype table. */
export const publishers = sqliteTable(
  'publishers',
  {
    id: text('id').primaryKey(),
    kind: text('kind', { enum: PUBLISHER_KINDS }).notNull(),
    slug: text('slug').notNull(),
    displayName: text('display_name').notNull(),
    status: text('status', { enum: PUBLISHER_STATUSES }).notNull().default('active'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('publishers_kind_slug_unique').on(table.kind, table.slug),
    check('publishers_kind_check', sql`${table.kind} in (${inList(PUBLISHER_KINDS)})`),
    check('publishers_status_check', sql`${table.status} in (${inList(PUBLISHER_STATUSES)})`),
  ],
);

/** One per Account. Its slug and display name are a projection of the Accounts public profile (ADR 0009). */
export const artists = sqliteTable('artists', {
  publisherId: text('publisher_id')
    .primaryKey()
    .references(() => publishers.id),
  accountSub: text('account_sub').notNull().unique(),
  bio: text('bio').notNull().default(''),
  linksJSON: text('links_json').notNull().default('[]'),
});

export const organizations = sqliteTable('organizations', {
  publisherId: text('publisher_id')
    .primaryKey()
    .references(() => publishers.id),
  createdByAccountSub: text('created_by_account_sub').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const organizationMembers = sqliteTable(
  'organization_members',
  {
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.publisherId),
    accountSub: text('account_sub').notNull(),
    role: text('role', { enum: ORGANIZATION_ROLES }).notNull(),
    joinedAt: integer('joined_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.organizationId, table.accountSub] }),
    index('organization_members_account_sub_idx').on(table.accountSub),
    check('organization_members_role_check', sql`${table.role} in (${inList(ORGANIZATION_ROLES)})`),
  ],
);

/** An invitation targets one Account, expires, and is accepted only by that Account with its token. */
export const organizationInvitations = sqliteTable(
  'organization_invitations',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.publisherId),
    inviteeAccountSub: text('invitee_account_sub').notNull(),
    role: text('role', { enum: ORGANIZATION_ROLES }).notNull(),
    tokenHash: text('token_hash').notNull(),
    invitedByAccountSub: text('invited_by_account_sub').notNull(),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
    status: text('status', { enum: INVITATION_STATUSES }).notNull().default('pending'),
  },
  (table) => [
    index('organization_invitations_organization_idx').on(table.organizationId, table.status),
    index('organization_invitations_invitee_idx').on(table.inviteeAccountSub, table.status),
    check('organization_invitations_role_check', sql`${table.role} in (${inList(ORGANIZATION_ROLES)})`),
    check('organization_invitations_status_check', sql`${table.status} in (${inList(INVITATION_STATUSES)})`),
  ],
);

/** A creating POST's result, bound to its actor, operation and request (docs/registry-spec.md section 7). */
export const idempotencyKeys = sqliteTable(
  'idempotency_keys',
  {
    actorSub: text('actor_sub').notNull(),
    operation: text('operation').notNull(),
    key: text('key').notNull(),
    requestDigest: text('request_digest').notNull(),
    status: integer('status').notNull(),
    resultJSON: text('result_json').notNull(),
    expiresAt: integer('expires_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.actorSub, table.operation, table.key] })],
);

/** Every update leaves one, with the acting Account and, where there is one, the Publisher. */
export const auditEvents = sqliteTable(
  'audit_events',
  {
    id: text('id').primaryKey(),
    actorSub: text('actor_sub').notNull(),
    publisherId: text('publisher_id'),
    action: text('action').notNull(),
    targetId: text('target_id').notNull(),
    requestId: text('request_id').notNull(),
    createdAt: integer('created_at').notNull(),
    detailJSON: text('detail_json').notNull().default('{}'),
  },
  (table) => [index('audit_events_target_idx').on(table.targetId, table.createdAt)],
);

/** A draft's states (docs/registry-spec.md section 8); this Worker moves it as far as UPLOADED. */
export const DRAFT_STATES = [
  'DRAFT',
  'UPLOADING',
  'UPLOADED',
  'SCANNING',
  'NEEDS_FIX',
  'SCANNED',
  'PREPARING',
  'READY',
  'FAILED',
  'CANCELLED',
  'PUBLISHED',
  'YANKED',
] as const;
export type DraftState = (typeof DRAFT_STATES)[number];

/**
 * A registration in progress under one Publisher, fixed when it is created. `generation` advances with every edit, so
 * a stale job or upload never moves a newer draft on. `distribution_id` stays empty for a new registration until it is
 * first published.
 */
export const drafts = sqliteTable(
  'drafts',
  {
    id: text('id').primaryKey(),
    publisherId: text('publisher_id')
      .notNull()
      .references(() => publishers.id),
    distributionId: text('distribution_id'),
    createdByAccountSub: text('created_by_account_sub').notNull(),
    generation: integer('generation').notNull().default(1),
    state: text('state', { enum: DRAFT_STATES }).notNull().default('DRAFT'),
    configJSON: text('config_json').notNull().default('{}'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('drafts_publisher_idx').on(table.publisherId, table.updatedAt),
    check('drafts_state_check', sql`${table.state} in (${inList(DRAFT_STATES)})`),
    check('drafts_generation_check', sql`${table.generation} >= 1`),
  ],
);

export const UPLOAD_SESSION_STATES = ['open', 'completed', 'aborted'] as const;
export type UploadSessionState = (typeof UPLOAD_SESSION_STATES)[number];

/** One file of a draft, uploaded through an R2 multipart upload under a key the client never chooses. */
export const uploadSessions = sqliteTable(
  'upload_sessions',
  {
    id: text('id').primaryKey(),
    draftId: text('draft_id')
      .notNull()
      .references(() => drafts.id),
    path: text('path').notNull(),
    /** `packagePathCollisionKey(path)`: paths that differ only in case or normalization collide. */
    pathKey: text('path_key').notNull(),
    r2Key: text('r2_key').notNull().unique(),
    uploadId: text('upload_id').notNull(),
    expectedSize: integer('expected_size').notNull(),
    state: text('state', { enum: UPLOAD_SESSION_STATES }).notNull().default('open'),
    createdByAccountSub: text('created_by_account_sub').notNull(),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
  },
  (table) => [
    index('upload_sessions_draft_idx').on(table.draftId, table.state),
    index('upload_sessions_path_idx').on(table.draftId, table.pathKey),
    index('upload_sessions_expiry_idx').on(table.state, table.expiresAt),
    check('upload_sessions_state_check', sql`${table.state} in (${inList(UPLOAD_SESSION_STATES)})`),
    check('upload_sessions_size_check', sql`${table.expectedSize} >= 0`),
  ],
);

export const uploadParts = sqliteTable(
  'upload_parts',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => uploadSessions.id),
    partNumber: integer('part_number').notNull(),
    etag: text('etag').notNull(),
    size: integer('size').notNull(),
  },
  (table) => [primaryKey({ columns: [table.sessionId, table.partNumber] })],
);

/** The files a draft generation is made of, fixed when its inventory is committed. */
export const uploadInventory = sqliteTable(
  'upload_inventory',
  {
    draftId: text('draft_id')
      .notNull()
      .references(() => drafts.id),
    generation: integer('generation').notNull(),
    path: text('path').notNull(),
    sessionId: text('session_id')
      .notNull()
      .references(() => uploadSessions.id),
    expectedSize: integer('expected_size').notNull(),
  },
  (table) => [primaryKey({ columns: [table.draftId, table.generation, table.path] })],
);

export const JOB_KINDS = ['scan', 'prepare'] as const;
export const JOB_STATES = ['queued', 'running', 'succeeded', 'failed', 'cancelled'] as const;
export type JobState = (typeof JOB_STATES)[number];

/** Work on one draft generation; a job of an older generation can never move the draft. */
export const jobs = sqliteTable(
  'jobs',
  {
    id: text('id').primaryKey(),
    draftId: text('draft_id')
      .notNull()
      .references(() => drafts.id),
    generation: integer('generation').notNull(),
    kind: text('kind', { enum: JOB_KINDS }).notNull(),
    state: text('state', { enum: JOB_STATES }).notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    workflowId: text('workflow_id'),
    reportKey: text('report_key'),
    progressJSON: text('progress_json').notNull().default('{}'),
    leaseUntil: integer('lease_until'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('jobs_state_lease_idx').on(table.state, table.leaseUntil),
    index('jobs_draft_idx').on(table.draftId, table.createdAt),
    check('jobs_kind_check', sql`${table.kind} in (${inList(JOB_KINDS)})`),
    check('jobs_state_check', sql`${table.state} in (${inList(JOB_STATES)})`),
  ],
);

/** Who an uploader says they are toward the work (docs/registry-spec.md section 10.1). */
export const RIGHTS_ROLES = ['author', 'licensed-distributor', 'addon-author'] as const;

/**
 * An uploader's rights declaration for a draft, kept as a record of who declared what under which terms. Rows are
 * never updated: a new declaration supersedes the older ones.
 */
export const rightsDeclarations = sqliteTable(
  'rights_declarations',
  {
    id: text('id').primaryKey(),
    draftId: text('draft_id')
      .notNull()
      .references(() => drafts.id),
    publisherId: text('publisher_id')
      .notNull()
      .references(() => publishers.id),
    accountSub: text('account_sub').notNull(),
    role: text('role', { enum: RIGHTS_ROLES }).notNull(),
    usesJSON: text('uses_json').notNull(),
    sourceURL: text('source_url'),
    termsVersion: text('terms_version').notNull(),
    declaredAt: integer('declared_at').notNull(),
  },
  (table) => [
    index('rights_declarations_draft_idx').on(table.draftId, table.declaredAt),
    check('rights_declarations_role_check', sql`${table.role} in (${inList(RIGHTS_ROLES)})`),
  ],
);
