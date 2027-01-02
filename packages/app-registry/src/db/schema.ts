import { sql } from 'drizzle-orm';
export { notification, pushMute, pushSubscription } from '@be-music/service-notifications/schema';
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/**
 * The Registry's D1 schema (docs/registry-spec.md section 8). IDs are UUID v7 as TEXT, times are Unix milliseconds as
 * INTEGER, JSON is TEXT stored after validation. Accounts live in another database, so an account is its OIDC `sub`
 * (`account_sub`) with no foreign key.
 */

export const PUBLISHER_KINDS = ['artist', 'team'] as const;
export type PublisherKind = (typeof PUBLISHER_KINDS)[number];

export const PUBLISHER_STATUSES = ['active', 'suspended'] as const;

export const TEAM_ROLES = ['owner', 'admin', 'editor'] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

export const INVITATION_STATUSES = ['pending', 'accepted', 'revoked'] as const;

const inList = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '));

/** The publishing identity Artists and Teams share; its kind matches the row in the subtype table. */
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

export const teams = sqliteTable('teams', {
  publisherId: text('publisher_id')
    .primaryKey()
    .references(() => publishers.id),
  createdByAccountSub: text('created_by_account_sub').notNull(),
  createdAt: integer('created_at').notNull(),
  /** The R2 key (in `ARTIFACTS`) of the avatar a member uploaded, or null for the generated one. */
  avatarKey: text('avatar_key'),
});

export const teamMembers = sqliteTable(
  'team_members',
  {
    teamId: text('team_id')
      .notNull()
      .references(() => teams.publisherId),
    accountSub: text('account_sub').notNull(),
    role: text('role', { enum: TEAM_ROLES }).notNull(),
    joinedAt: integer('joined_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.teamId, table.accountSub] }),
    index('team_members_account_sub_idx').on(table.accountSub),
    check('team_members_role_check', sql`${table.role} in (${inList(TEAM_ROLES)})`),
  ],
);

/**
 * An invitation expires and is accepted once, with its token. It targets one Account, or nobody yet
 * (`invitee_account_sub` is null): whoever accepts such an open invitation first becomes its invitee.
 */
export const teamInvitations = sqliteTable(
  'team_invitations',
  {
    id: text('id').primaryKey(),
    teamId: text('team_id')
      .notNull()
      .references(() => teams.publisherId),
    inviteeAccountSub: text('invitee_account_sub'),
    role: text('role', { enum: TEAM_ROLES }).notNull(),
    tokenHash: text('token_hash').notNull(),
    invitedByAccountSub: text('invited_by_account_sub').notNull(),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
    status: text('status', { enum: INVITATION_STATUSES }).notNull().default('pending'),
  },
  (table) => [
    index('team_invitations_team_idx').on(table.teamId, table.status),
    index('team_invitations_invitee_idx').on(table.inviteeAccountSub, table.status),
    check('team_invitations_role_check', sql`${table.role} in (${inList(TEAM_ROLES)})`),
    check('team_invitations_status_check', sql`${table.status} in (${inList(INVITATION_STATUSES)})`),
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
  (table) => [
    primaryKey({ columns: [table.actorSub, table.operation, table.key] }),
    index('idempotency_keys_expiry_idx').on(table.expiresAt),
  ],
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
  (table) => [
    index('audit_events_target_idx').on(table.targetId, table.createdAt),
    // The drafts an Account started, which the daily quota counts.
    index('audit_events_draft_starts_idx')
      .on(table.actorSub, table.createdAt)
      .where(sql`${table.action} = 'draft.create'`),
  ],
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
 * A registration in progress under one Publisher, which only a transfer of its Track changes. `generation` advances with every edit, so
 * a stale job or upload never moves a newer draft on. `distribution_id` stays empty for a new registration until it is
 * first published. `package_id` names the Package of the same Publisher that a draft started from it joins
 * once published (section 3.4).
 */
export const drafts = sqliteTable(
  'drafts',
  {
    id: text('id').primaryKey(),
    publisherId: text('publisher_id')
      .notNull()
      .references(() => publishers.id),
    distributionId: text('distribution_id'),
    packageId: text('package_id').references(() => packages.id),
    /** The published main BMS whose assets this add-on can use. */
    addOnReleaseId: text('add_on_release_id'),
    addOnReviewGeneration: integer('add_on_review_generation'),
    addOnReview: text('add_on_review', { enum: ['approved', 'rejected'] }),
    createdByAccountSub: text('created_by_account_sub').notNull(),
    generation: integer('generation').notNull().default(1),
    state: text('state', { enum: DRAFT_STATES }).notNull().default('DRAFT'),
    configJSON: text('config_json').notNull().default('{}'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    /** Set while the registration is archived: the author's lists leave it out, and nothing else changes. */
    archivedAt: integer('archived_at'),
    /** When the hourly cleanup last found the draft waiting on somebody else, which its author's time runs from. */
    waitedAt: integer('waited_at'),
  },
  (table) => [
    index('drafts_publisher_idx').on(table.publisherId, table.updatedAt),
    index('drafts_creator_idx').on(table.createdByAccountSub, table.createdAt),
    index('drafts_package_idx').on(table.packageId),
    index('drafts_add_on_release_idx').on(table.addOnReleaseId),
    // The registrations the Cron looks for every minute.
    index('drafts_state_idx').on(table.state, table.updatedAt),
    check('drafts_state_check', sql`${table.state} in (${inList(DRAFT_STATES)})`),
    check('drafts_generation_check', sql`${table.generation} >= 1`),
  ],
);

export const UPLOAD_SESSION_STATES = ['open', 'completed', 'aborted'] as const;
export type UploadSessionState = (typeof UPLOAD_SESSION_STATES)[number];

/**
 * Where a session's bytes are: in staging under `r2_key`, as the browser sent them, or in the artifacts bucket as the
 * blob of its SHA-256, which the Registry held already (a claimed file, docs/registry-spec.md section 5.1).
 */
export const UPLOAD_SESSION_SOURCES = ['staging', 'blob'] as const;
export type UploadSessionSource = (typeof UPLOAD_SESSION_SOURCES)[number];

/** One file of a draft, uploaded through an R2 multipart upload under a key the client never chooses. */
export const uploadSessions = sqliteTable(
  'upload_sessions',
  {
    id: text('id').primaryKey(),
    draftId: text('draft_id')
      .notNull()
      .references(() => drafts.id),
    path: text('path').notNull(),
    /** `distributionPathCollisionKey(path)`: paths that differ only in case or normalization collide. */
    pathKey: text('path_key').notNull(),
    r2Key: text('r2_key').notNull().unique(),
    uploadId: text('upload_id').notNull(),
    expectedSize: integer('expected_size').notNull(),
    /**
     * The file's SHA-256, computed by the server as the file arrived: set for a file of an upload bundle, whose bytes
     * the Worker holds, so the scan need not read it again. Null for a multipart upload, which the scan hashes.
     */
    sha256: text('sha256'),
    /** When the file last changed, as the client dated it (`ModifiedAt`); null when it sent no date. */
    modifiedAt: text('modified_at'),
    /** `blob` for a claimed file: nothing is in staging, `r2_key` is unused and `sha256` names the blob. */
    source: text('source', { enum: UPLOAD_SESSION_SOURCES }).notNull().default('staging'),
    state: text('state', { enum: UPLOAD_SESSION_STATES }).notNull().default('open'),
    createdByAccountSub: text('created_by_account_sub').notNull(),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
  },
  (table) => [
    index('idx_upload_sessions_draft_state_path').on(table.draftId, table.state, table.path),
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
  (table) => [
    primaryKey({ columns: [table.draftId, table.generation, table.path] }),
    // Deleting an upload session looks for the files that name it.
    index('upload_inventory_session_idx').on(table.sessionId),
  ],
);

/** `permissions` prepares what a published Release needs for a use its publisher allows later. */
export const JOB_KINDS = ['scan', 'prepare', 'permissions'] as const;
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
    /**
     * Set while a job that stopped for a passing reason waits to run again (`deferJob` in `src/jobs/runner.ts`): the
     * job stays queued but is not claimed, and holds no preparation slot, until the sweep clears it after this time.
     */
    retryAt: integer('retry_at'),
    /** How many times the job was put off like that; it fails for good after `MAX_JOB_DEFERRALS`. */
    deferrals: integer('deferrals').notNull().default(0),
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

/** The musical work a Distribution delivers (docs/registry-spec.md sections 4.1 and 8). */
export const ADD_ON_POLICIES = ['closed', 'approval', 'open'] as const;
export type AddOnPolicy = (typeof ADD_ON_POLICIES)[number];
/**
 * The policy a new track takes when its registration chose none. The column's SQL default stays `closed` for the rows
 * written before; a new track is inserted with its policy.
 */
export const DEFAULT_ADD_ON_POLICY: AddOnPolicy = 'approval';

export const tracks = sqliteTable(
  'tracks',
  {
    id: text('id').primaryKey(),
    publisherId: text('publisher_id')
      .notNull()
      .references(() => publishers.id),
    title: text('title').notNull(),
    artist: text('artist').notNull(),
    genre: text('genre'),
    /** Title, artist, genre and the charts' subtitles, NFKC and lower-cased, for the partial-match search (section 8). */
    searchText: text('search_text').notNull(),
    addOnPolicy: text('add_on_policy', { enum: ADD_ON_POLICIES }).notNull().default('closed'),
    /**
     * The Scoreboard's chartset (BMS Search's work) the track's charts are filed under, when they agree on one: a
     * reference for suggesting tracks of the same work, never for ownership or permissions (section 5.2, ADR 0055).
     */
    chartsetId: text('chartset_id'),
    /** When the Scoreboard was last asked for the chartset; null until it first is. */
    chartsetCheckedAt: integer('chartset_checked_at'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('tracks_publisher_idx').on(table.publisherId),
    index('tracks_chartset_idx').on(table.chartsetId),
    // The public list, newest first.
    index('tracks_created_idx').on(table.createdAt, table.id),
    check('tracks_add_on_policy_check', sql`${table.addOnPolicy} in (${inList(ADD_ON_POLICIES)})`),
  ],
);

/** The delivery unit of one BMS: its Releases count up from revision 1, never reusing a number. */
export const distributions = sqliteTable(
  'distributions',
  {
    id: text('id').primaryKey(),
    trackId: text('track_id')
      .notNull()
      .references(() => tracks.id),
    publisherId: text('publisher_id')
      .notNull()
      .references(() => publishers.id),
    nextRevision: integer('next_revision').notNull().default(1),
    /** The latest published Release; empty when it was taken down (section 8). */
    currentReleaseId: text('current_release_id'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('distributions_publisher_idx').on(table.publisherId),
    index('distributions_track_idx').on(table.trackId),
    index('distributions_current_release_idx').on(table.currentReleaseId),
    check('distributions_revision_check', sql`${table.nextRevision} >= 1`),
  ],
);

/** A logical chart, kept across the revisions of its Distribution. */
export const charts = sqliteTable(
  'charts',
  {
    id: text('id').primaryKey(),
    trackId: text('track_id')
      .notNull()
      .references(() => tracks.id),
    ownerPublisherId: text('owner_publisher_id')
      .notNull()
      .references(() => publishers.id),
    logicalLabel: text('logical_label').notNull(),
  },
  (table) => [index('charts_track_idx').on(table.trackId)],
);

/** One version of a chart file's bytes, with the hashes it is looked up by. */
export const chartRevisions = sqliteTable(
  'chart_revisions',
  {
    id: text('id').primaryKey(),
    chartId: text('chart_id')
      .notNull()
      .references(() => charts.id),
    sha256: text('sha256').notNull(),
    md5: text('md5').notNull(),
    chartFingerprint: text('chart_fingerprint').notNull(),
    format: text('format').notNull(),
    metadataJSON: text('metadata_json').notNull(),
  },
  (table) => [
    uniqueIndex('chart_revisions_chart_sha256_idx').on(table.chartId, table.sha256),
    index('chart_revisions_sha256_idx').on(table.sha256),
    index('chart_revisions_md5_idx').on(table.md5),
    index('chart_revisions_fingerprint_idx').on(table.chartFingerprint),
  ],
);

/**
 * A chart file the Registry does not host, identified from its bytes for Courses and difficulty tables (section 3.7):
 * the hashes it is looked up by and the chart fingerprint the server computed. The file itself is not kept.
 */
export const chartIdentities = sqliteTable(
  'chart_identities',
  {
    sha256: text('sha256').primaryKey(),
    md5: text('md5').notNull(),
    chartFingerprint: text('chart_fingerprint').notNull(),
    format: text('format').notNull(),
    title: text('title').notNull(),
    artist: text('artist'),
    identifiedByAccountSub: text('identified_by_account_sub').notNull(),
    createdAt: integer('created_at').notNull(),
    /**
     * Whether what a fingerprint covers has changed for this chart since: no lookup finds it until its file is
     * identified again. A migration sets it, as the Registry has no file to compute the new fingerprint from.
     */
    outdated: integer('outdated', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [index('chart_identities_md5_idx').on(table.md5)],
);

export const RELEASE_STATES = ['published', 'yanked'] as const;
export type ReleaseState = (typeof RELEASE_STATES)[number];

/** Who may find a Release: everyone, those holding its link, or its Publisher only (section 3.3). */
export const RELEASE_VISIBILITIES = ['public', 'unlisted', 'private'] as const;
export type ReleaseVisibility = (typeof RELEASE_VISIBILITIES)[number];

/** A published, immutable version of a Distribution; its manifest lives in R2 under `manifest_key`. */
export const releases = sqliteTable(
  'releases',
  {
    id: text('id').primaryKey(),
    distributionId: text('distribution_id')
      .notNull()
      .references(() => distributions.id),
    draftId: text('draft_id')
      .notNull()
      .references(() => drafts.id),
    revision: integer('revision').notNull(),
    manifestKey: text('manifest_key').notNull(),
    catalogChartsJSON: text('catalog_charts_json'),
    /** No longer used; a later migration drops it (docs/registry-operations.md section 1). */
    catalogMetadataDueAt: integer('catalog_metadata_due_at').default(0),
    manifestDigest: text('manifest_digest').notNull(),
    /** Digest of the immutable copy whose chart metadata was completed after publication, when one exists. */
    metadataManifestDigest: text('metadata_manifest_digest'),
    /** The R2 prefix of the Bemuse export, when the Release has one. */
    bemusePrefix: text('bemuse_prefix'),
    state: text('state', { enum: RELEASE_STATES }).notNull().default('published'),
    visibility: text('visibility', { enum: RELEASE_VISIBILITIES }).notNull(),
    rightsJSON: text('rights_json').notNull(),
    publishedAt: integer('published_at').notNull(),
    /** When its chart files last changed (`filesModifiedAtSQL`); null when their uploads gave no usable time. */
    filesModifiedAt: integer('files_modified_at'),
    yankedAt: integer('yanked_at'),
    /** Set while a moderator holds the Release over a report, for review: nothing serves or lists it meanwhile. */
    heldAt: integer('held_at'),
  },
  (table) => [
    uniqueIndex('releases_distribution_revision_idx').on(table.distributionId, table.revision),
    index('releases_distribution_state_idx').on(table.distributionId, table.state, table.revision),
    index('idx_releases_state_rights').on(table.state, table.publishedAt, table.id),
    index('releases_listing_idx').on(table.state, table.visibility, table.publishedAt),
    // The expression of `MODIFIED_KEY` (src/browse/track-sort.ts).
    index('releases_modified_idx').on(sql`coalesce(${table.filesModifiedAt}, ${table.publishedAt})`, table.id),
    index('releases_draft_idx').on(table.draftId),
    index('releases_bemuse_prefix_idx').on(table.bemusePrefix),
    check('releases_state_check', sql`${table.state} in (${inList(RELEASE_STATES)})`),
    check('releases_visibility_check', sql`${table.visibility} in (${inList(RELEASE_VISIBILITIES)})`),
  ],
);

/** The chart revisions a Release delivers, and the path of each in its files. */
export const releaseCharts = sqliteTable(
  'release_charts',
  {
    releaseId: text('release_id')
      .notNull()
      .references(() => releases.id),
    chartRevisionId: text('chart_revision_id')
      .notNull()
      .references(() => chartRevisions.id),
    sourcePath: text('source_path').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.releaseId, table.chartRevisionId] }),
    index('release_charts_revision_idx').on(table.chartRevisionId),
  ],
);

/** A content-addressed file in the artifacts bucket. */
export const blobs = sqliteTable('blobs', {
  sha256: text('sha256').primaryKey(),
  size: integer('size').notNull(),
  r2Key: text('r2_key').notNull(),
  createdAt: integer('created_at').notNull(),
});

/** The blobs a Release may deliver: the Delivery Worker serves nothing else under its URLs (section 9.2). */
export const releaseBlobs = sqliteTable(
  'release_blobs',
  {
    releaseId: text('release_id')
      .notNull()
      .references(() => releases.id),
    sha256: text('sha256')
      .notNull()
      .references(() => blobs.sha256),
    role: text('role').notNull(),
    mediaType: text('media_type').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.releaseId, table.sha256, table.role] }),
    index('release_blobs_sha256_idx').on(table.sha256),
  ],
);

export const OUTBOX_STATUSES = ['pending', 'done', 'failed'] as const;

/** Events to deliver after a publication change commits (catalog regeneration, cache purges). */
export const outbox = sqliteTable(
  'outbox',
  {
    id: text('id').primaryKey(),
    eventType: text('event_type').notNull(),
    payloadJSON: text('payload_json').notNull(),
    status: text('status', { enum: OUTBOX_STATUSES }).notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: integer('next_attempt_at').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('outbox_status_idx').on(table.status, table.nextAttemptAt),
    check('outbox_status_check', sql`${table.status} in (${inList(OUTBOX_STATUSES)})`),
  ],
);

export const REPORT_CATEGORIES = ['rights', 'abuse', 'impersonation', 'malware', 'broken', 'other'] as const;
export const REPORT_STATUSES = ['open', 'resolved', 'dismissed'] as const;

/** A report about a Release; the reporter's text lives in R2 under `evidence_key`, never in D1 (section 10). */
export const reports = sqliteTable(
  'reports',
  {
    id: text('id').primaryKey(),
    releaseId: text('release_id')
      .notNull()
      .references(() => releases.id),
    reporterSub: text('reporter_sub'),
    category: text('category', { enum: REPORT_CATEGORIES }).notNull(),
    status: text('status', { enum: REPORT_STATUSES }).notNull().default('open'),
    /** When a moderator held the Release over this report; the hold lasts while the report is open (section 10.1). */
    heldAt: integer('held_at'),
    evidenceKey: text('evidence_key').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('reports_status_idx').on(table.status, table.createdAt),
    index('reports_release_idx').on(table.releaseId),
    check('reports_category_check', sql`${table.category} in (${inList(REPORT_CATEGORIES)})`),
    check('reports_status_check', sql`${table.status} in (${inList(REPORT_STATUSES)})`),
  ],
);

/** What a catalog lists: a Publisher's or a Track's native catalog, or a Bemuse catalog (sections 3.6 and 6.2). */
export const CATALOG_KINDS = [
  'artist',
  'team',
  'track',
  'bemuse',
  'bemuse-artist',
  'bemuse-team',
  'package',
  'bemuse-package',
  'chart',
] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];

/**
 * The current generation of each catalog and the R2 snapshot of it, once built. A publication change advances the
 * generation and clears the snapshot; the next read or the outbox builds it again (section 3.6). The key names the
 * builder of the snapshot (`CATALOG_BUILDER`). The global Bemuse catalog has the empty `target_id`.
 */
export const catalogGenerations = sqliteTable(
  'catalog_generations',
  {
    targetKind: text('target_kind', { enum: CATALOG_KINDS }).notNull(),
    targetId: text('target_id').notNull(),
    generation: integer('generation').notNull(),
    snapshotKey: text('snapshot_key'),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.targetKind, table.targetId] }),
    check('catalog_generations_kind_check', sql`${table.targetKind} in (${inList(CATALOG_KINDS)})`),
  ],
);

/** Who may see a Package: listed and searchable, or reachable only by its URL (section 3.4). */
export const PACKAGE_VISIBILITIES = ['public', 'unlisted', 'private'] as const;
export type PackageVisibility = (typeof PACKAGE_VISIBILITIES)[number];

/** A Package is a draft until its first Edition, and taken down by its Publisher. */
export const PACKAGE_STATES = ['draft', 'published', 'yanked'] as const;
export type PackageState = (typeof PACKAGE_STATES)[number];

/**
 * A collection of Releases a Publisher owns (section 3.4). The row holds what its latest Edition published; edits wait
 * in `package_drafts` until the next Edition. `next_revision` is the revision the next Edition takes.
 */
export const packages = sqliteTable(
  'packages',
  {
    id: text('id').primaryKey(),
    ownerPublisherId: text('owner_publisher_id')
      .notNull()
      .references(() => publishers.id),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    visibility: text('visibility', { enum: PACKAGE_VISIBILITIES }).notNull(),
    state: text('state', { enum: PACKAGE_STATES }).notNull().default('draft'),
    currentEditionId: text('current_edition_id'),
    nextRevision: integer('next_revision').notNull().default(1),
    searchText: text('search_text').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('packages_owner_idx').on(table.ownerPublisherId),
    check('packages_visibility_check', sql`${table.visibility} in (${inList(PACKAGE_VISIBILITIES)})`),
    check('packages_state_check', sql`${table.state} in (${inList(PACKAGE_STATES)})`),
  ],
);

/** A published, fixed version of a Package: its entries never change (section 3.4). */
export const packageEditions = sqliteTable(
  'package_editions',
  {
    id: text('id').primaryKey(),
    packageId: text('package_id')
      .notNull()
      .references(() => packages.id),
    revision: integer('revision').notNull(),
    title: text('title').notNull(),
    /** The SHA-256 of the Edition's canonical entries, so a client can tell two Editions apart. */
    digest: text('digest').notNull(),
    publishedByAccountSub: text('published_by_account_sub').notNull(),
    publishedAt: integer('published_at').notNull(),
  },
  (table) => [uniqueIndex('package_editions_revision_idx').on(table.packageId, table.revision)],
);

/** The Releases of an Edition in order, with the charts it selects (`null`: all of them). */
export const packageEntries = sqliteTable(
  'package_entries',
  {
    editionId: text('edition_id')
      .notNull()
      .references(() => packageEditions.id),
    position: integer('position').notNull(),
    releaseId: text('release_id')
      .notNull()
      .references(() => releases.id),
    selectedChartIdsJSON: text('selected_chart_ids_json'),
  },
  (table) => [
    primaryKey({ columns: [table.editionId, table.position] }),
    uniqueIndex('package_entries_release_unique').on(table.editionId, table.releaseId),
    index('package_entries_release_idx').on(table.releaseId),
  ],
);

/** The edits waiting for the next Edition; `generation` advances on every edit (`If-Match`). */
export const packageDrafts = sqliteTable('package_drafts', {
  packageId: text('package_id')
    .primaryKey()
    .references(() => packages.id),
  generation: integer('generation').notNull(),
  metadataJSON: text('metadata_json').notNull(),
  updatedByAccountSub: text('updated_by_account_sub').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const packageDraftEntries = sqliteTable(
  'package_draft_entries',
  {
    packageId: text('package_id')
      .notNull()
      .references(() => packages.id),
    position: integer('position').notNull(),
    releaseId: text('release_id')
      .notNull()
      .references(() => releases.id),
    selectedChartIdsJSON: text('selected_chart_ids_json'),
  },
  (table) => [
    primaryKey({ columns: [table.packageId, table.position] }),
    uniqueIndex('package_draft_entries_release_unique').on(table.packageId, table.releaseId),
    index('package_draft_entries_release_idx').on(table.releaseId),
  ],
);

/** Permission scopes a distributor gives other Publishers' Packages: all public ones, or one by ID. */
export const PACKAGE_GRANT_SCOPES = ['public_packages', 'specific_package'] as const;
export type PackageGrantScope = (typeof PACKAGE_GRANT_SCOPES)[number];

/**
 * A distributor's permission for other Publishers' Packages to list a Release (section 3.4). Revoking keeps the
 * row with `revoked_at`, and granting again clears it; the empty `package_id` is the scope of all public ones.
 */
export const releasePackageGrants = sqliteTable(
  'release_package_grants',
  {
    releaseId: text('release_id')
      .notNull()
      .references(() => releases.id),
    scope: text('scope', { enum: PACKAGE_GRANT_SCOPES }).notNull(),
    packageId: text('package_id').notNull(),
    grantedByAccountSub: text('granted_by_account_sub').notNull(),
    createdAt: integer('created_at').notNull(),
    revokedAt: integer('revoked_at'),
  },
  (table) => [
    primaryKey({ columns: [table.releaseId, table.scope, table.packageId] }),
    check('release_package_grants_scope_check', sql`${table.scope} in (${inList(PACKAGE_GRANT_SCOPES)})`),
    check('release_package_grants_target_check', sql`(${table.scope} = 'public_packages') = (${table.packageId} = '')`),
  ],
);

/** What an Account can subscribe to (section 3.5). */
export const SUBSCRIPTION_KINDS = ['artist', 'team', 'package', 'track', 'chart'] as const;
export type SubscriptionKind = (typeof SUBSCRIPTION_KINDS)[number];

export const TRANSFER_KINDS = ['track', 'package'] as const;
export type TransferKind = (typeof TRANSFER_KINDS)[number];

export const TRANSFER_STATUSES = ['pending', 'accepted', 'declined', 'cancelled'] as const;

/**
 * An offer to hand a Track or a Package over to another Publisher (section 3.9, ADR 0081). It moves when somebody who
 * may publish for that Publisher accepts; the row stays as the record of it.
 */
export const transfers = sqliteTable(
  'transfers',
  {
    id: text('id').primaryKey(),
    kind: text('kind', { enum: TRANSFER_KINDS }).notNull(),
    /** The Track's or the Package's ID. */
    targetId: text('target_id').notNull(),
    fromPublisherId: text('from_publisher_id')
      .notNull()
      .references(() => publishers.id),
    toPublisherId: text('to_publisher_id')
      .notNull()
      .references(() => publishers.id),
    status: text('status', { enum: TRANSFER_STATUSES }).notNull().default('pending'),
    offeredByAccountSub: text('offered_by_account_sub').notNull(),
    createdAt: integer('created_at').notNull(),
    decidedByAccountSub: text('decided_by_account_sub'),
    decidedAt: integer('decided_at'),
  },
  (table) => [
    // One offer of a work at a time.
    uniqueIndex('transfers_pending_unique')
      .on(table.kind, table.targetId)
      .where(sql`status = 'pending'`),
    index('transfers_to_idx').on(table.toPublisherId, table.status),
    index('transfers_from_idx').on(table.fromPublisherId, table.status),
    check('transfers_kind_check', sql`${table.kind} in (${inList(TRANSFER_KINDS)})`),
    check('transfers_status_check', sql`${table.status} in (${inList(TRANSFER_STATUSES)})`),
  ],
);

/** An Account's subscriptions, synced across its devices; subscribing never copies tracks (section 3.5). */
export const subscriptions = sqliteTable(
  'subscriptions',
  {
    accountSub: text('account_sub').notNull(),
    targetKind: text('target_kind', { enum: SUBSCRIPTION_KINDS }).notNull(),
    targetId: text('target_id').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountSub, table.targetKind, table.targetId] }),
    check('subscriptions_kind_check', sql`${table.targetKind} in (${inList(SUBSCRIPTION_KINDS)})`),
  ],
);

/** How a Course is played (`CourseKind` of `@be-music/player-engine/course`); a dan certification is `grade`. */
export const COURSE_KINDS = ['grade', 'expert', 'nonstop'] as const;
export type CourseKindName = (typeof COURSE_KINDS)[number];

/** Courses are listed and searched (`public`) or reached by link only (`unlisted`); a draft is private. */
export const COURSE_VISIBILITIES = ['public', 'unlisted', 'private'] as const;
export type CourseVisibility = (typeof COURSE_VISIBILITIES)[number];

export const COURSE_STATES = ['draft', 'published', 'yanked'] as const;
export type CourseState = (typeof COURSE_STATES)[number];

/**
 * Charts played in order, a Publisher owns (section 3.7). The row holds what its latest revision published; edits wait
 * in `course_drafts`. `next_revision` is the revision the next publication takes.
 */
export const courses = sqliteTable(
  'courses',
  {
    id: text('id').primaryKey(),
    ownerPublisherId: text('owner_publisher_id')
      .notNull()
      .references(() => publishers.id),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    kind: text('kind', { enum: COURSE_KINDS }).notNull(),
    visibility: text('visibility', { enum: COURSE_VISIBILITIES }).notNull(),
    state: text('state', { enum: COURSE_STATES }).notNull().default('draft'),
    currentRevisionId: text('current_revision_id'),
    nextRevision: integer('next_revision').notNull().default(1),
    searchText: text('search_text').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('courses_owner_idx').on(table.ownerPublisherId),
    check('courses_kind_check', sql`${table.kind} in (${inList(COURSE_KINDS)})`),
    check('courses_visibility_check', sql`${table.visibility} in (${inList(COURSE_VISIBILITIES)})`),
    check('courses_state_check', sql`${table.state} in (${inList(COURSE_STATES)})`),
  ],
);

/** A published, immutable version of a Course, with every stage's chart fingerprint and the course fingerprint. */
export const courseRevisions = sqliteTable(
  'course_revisions',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id),
    revision: integer('revision').notNull(),
    courseFingerprint: text('course_fingerprint').notNull(),
    definitionJSON: text('definition_json').notNull(),
    publishedByAccountSub: text('published_by_account_sub').notNull(),
    publishedAt: integer('published_at').notNull(),
  },
  (table) => [
    uniqueIndex('course_revisions_revision_idx').on(table.courseId, table.revision),
    index('course_revisions_fingerprint_idx').on(table.courseFingerprint),
  ],
);

/** The edits waiting for the next revision; `generation` advances on every edit (`If-Match`). */
export const courseDrafts = sqliteTable('course_drafts', {
  courseId: text('course_id')
    .primaryKey()
    .references(() => courses.id),
  generation: integer('generation').notNull(),
  definitionJSON: text('definition_json').notNull(),
  updatedByAccountSub: text('updated_by_account_sub').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

/** Difficulty tables are listed and searched (`public`) or reached by URL only (`unlisted`); a draft is private. */
export const TABLE_VISIBILITIES = ['public', 'unlisted', 'private'] as const;
export type TableVisibility = (typeof TABLE_VISIBILITIES)[number];

export const TABLE_STATES = ['draft', 'published', 'yanked'] as const;
export type TableState = (typeof TABLE_STATES)[number];

/**
 * A difficulty table a Publisher owns (section 3.7): charts with levels, plus courses, served in the de facto table
 * format under `/tables/{slug}/`. The row holds what its latest revision published; edits wait in its draft.
 */
export const difficultyTables = sqliteTable(
  'difficulty_tables',
  {
    id: text('id').primaryKey(),
    ownerPublisherId: text('owner_publisher_id')
      .notNull()
      .references(() => publishers.id),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    symbol: text('symbol').notNull(),
    visibility: text('visibility', { enum: TABLE_VISIBILITIES }).notNull(),
    state: text('state', { enum: TABLE_STATES }).notNull().default('draft'),
    currentRevisionId: text('current_revision_id'),
    nextRevision: integer('next_revision').notNull().default(1),
    searchText: text('search_text').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('difficulty_tables_owner_idx').on(table.ownerPublisherId),
    check('difficulty_tables_visibility_check', sql`${table.visibility} in (${inList(TABLE_VISIBILITIES)})`),
    check('difficulty_tables_state_check', sql`${table.state} in (${inList(TABLE_STATES)})`),
  ],
);

/** A publication of a table: its `header.json` and `data.json` in R2, kept so revisions can be compared. */
export const difficultyTableRevisions = sqliteTable(
  'difficulty_table_revisions',
  {
    id: text('id').primaryKey(),
    tableId: text('table_id')
      .notNull()
      .references(() => difficultyTables.id),
    revision: integer('revision').notNull(),
    headerKey: text('header_key').notNull(),
    dataKey: text('data_key').notNull(),
    /** The SHA-256 of the published header and data. */
    digest: text('digest').notNull(),
    entryCount: integer('entry_count').notNull(),
    publishedByAccountSub: text('published_by_account_sub').notNull(),
    publishedAt: integer('published_at').notNull(),
  },
  (table) => [uniqueIndex('difficulty_table_revisions_revision_idx').on(table.tableId, table.revision)],
);

/** The table's edits waiting for the next revision: its name, symbol, level order and courses. */
export const difficultyTableDrafts = sqliteTable('difficulty_table_drafts', {
  tableId: text('table_id')
    .primaryKey()
    .references(() => difficultyTables.id),
  generation: integer('generation').notNull(),
  metadataJSON: text('metadata_json').notNull(),
  updatedByAccountSub: text('updated_by_account_sub').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

/** The draft's charts in order. `md5` is required for existing tools; `release_id` links a Registry Release. */
export const difficultyTableDraftEntries = sqliteTable(
  'difficulty_table_draft_entries',
  {
    tableId: text('table_id')
      .notNull()
      .references(() => difficultyTables.id),
    position: integer('position').notNull(),
    md5: text('md5').notNull(),
    sha256: text('sha256'),
    chartFingerprint: text('chart_fingerprint'),
    level: text('level').notNull(),
    title: text('title'),
    artist: text('artist'),
    url: text('url'),
    urlDiff: text('url_diff'),
    comment: text('comment'),
    releaseId: text('release_id').references(() => releases.id),
  },
  (table) => [
    primaryKey({ columns: [table.tableId, table.position] }),
    index('difficulty_table_draft_entries_release_idx').on(table.releaseId),
  ],
);

/**
 * Settings operators change while the Registry runs (docs/registry-spec.md section 9.3), one JSON value per key, so a
 * change takes effect at once without a deploy. `intake` pauses new uploads and jobs.
 */
export const registrySettings = sqliteTable('registry_settings', {
  key: text('key').primaryKey(),
  valueJSON: text('value_json').notNull(),
  updatedAt: integer('updated_at').notNull(),
  updatedBySub: text('updated_by_sub').notNull(),
});

/**
 * The Accounts a moderator gave a daily draft limit of their own (docs/registry-operations.md section 5.4). An Account
 * without a row has the default (`DRAFT_QUOTA`); a null `daily_limit` is no limit.
 */
export const draftQuotas = sqliteTable('draft_quotas', {
  accountSub: text('account_sub').primaryKey(),
  dailyLimit: integer('daily_limit'),
  updatedAt: integer('updated_at').notNull(),
  updatedBySub: text('updated_by_sub').notNull(),
});

/**
 * What a web recipe made of a source (docs/registry-spec.md section 5.3): the blob of the result, or why the source
 * is delivered as it is (`kept`). A preparation looks up every source it converts in one query, so a rerun or a later
 * draft with the same bytes converts only what is left.
 */
export const derivedFiles = sqliteTable(
  'derived_files',
  {
    recipeId: text('recipe_id').notNull(),
    sourceSha256: text('source_sha256').notNull(),
    sha256: text('sha256'),
    size: integer('size'),
    kept: text('kept', { enum: ['not-convertible', 'conversion-failed', 'not-smaller'] }),
    toolchain: text('toolchain').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.recipeId, table.sourceSha256] })],
);

/** Keep the revision after removal so a delayed write cannot recreate a subscription. */
export const subscriptionRevisions = sqliteTable(
  'subscription_revisions',
  {
    accountSub: text('account_sub').notNull(),
    targetKind: text('target_kind', { enum: SUBSCRIPTION_KINDS }).notNull(),
    targetId: text('target_id').notNull(),
    revision: integer('revision').notNull(),
  },
  (table) => [primaryKey({ columns: [table.accountSub, table.targetKind, table.targetId] })],
);

/**
 * How many of each kind the public lists hold, in one row, as the front page shows them (`src/browse/counts.ts`).
 * `counted_at` is when they were last counted, or when a count that is still running began.
 */
export const registryCounts = sqliteTable(
  'registry_counts',
  {
    id: integer('id').primaryKey(),
    tracks: integer('tracks').notNull(),
    packages: integer('packages').notNull(),
    courses: integer('courses').notNull(),
    tables: integer('tables').notNull(),
    artists: integer('artists').notNull(),
    countedAt: integer('counted_at').notNull(),
  },
  (table) => [check('registry_counts_single_row', sql`${table.id} = 1`)],
);
