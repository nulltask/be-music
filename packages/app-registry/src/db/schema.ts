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
