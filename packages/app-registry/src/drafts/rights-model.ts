import { REGISTRY_LIMITS, type Rights } from '@be-music/registry-schema';
import { desc, eq } from 'drizzle-orm';
import * as v from 'valibot';
import { auditRecord } from '../audit.ts';
import { newId, type Actor, type AppContext, type RegistryData } from '../context.ts';
import { ChangeRecord } from '../db/change.ts';
import type { Row } from '../db/rows.ts';
import { Problem } from '../http/problem.ts';
import { RIGHTS_ROLES, rightsDeclarations } from '../db/schema.ts';

/**
 * The terms the Registry asks uploaders to accept, named after the day they were written, until the operator configures `TERMS_VERSION`. A declaration made
 * under older terms is still recorded with the version it was made under; publishing asks for the current one.
 */
export const DEFAULT_TERMS_VERSION = '2027-01-01';

export const termsVersionOf = (c: AppContext) => c.env.TERMS_VERSION ?? DEFAULT_TERMS_VERSION;

/** The uses a declaration grants, one tick each (docs/registry-spec.md section 10.1). */
export const RIGHTS_USES = ['originalDownload', 'webPlayback', 'derivatives', 'bemuseDistribution'] as const;
export type RightsUse = (typeof RIGHTS_USES)[number];

const httpsURLSchema = v.pipe(
  v.string(),
  v.trim(),
  v.maxLength(REGISTRY_LIMITS.url),
  v.url(),
  v.check((value) => value.startsWith('https://'), 'Use an https:// URL.'),
);

export const rightsDeclarationSchema = v.pipe(
  v.strictObject({
    role: v.picklist(RIGHTS_ROLES),
    uses: v.strictObject(
      Object.fromEntries(RIGHTS_USES.map((use) => [use, v.boolean()])) as Record<RightsUse, v.BooleanSchema<undefined>>,
    ),
    /** Where the main BMS of an add-on is distributed; required for an add-on chart author. */
    sourceURL: v.optional(httpsURLSchema),
    /** The terms version the uploader read; it must be the current one. */
    termsVersion: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  }),
  v.forward(
    v.check(
      (input) => input.role !== 'addon-author' || input.sourceURL !== undefined,
      'An add-on chart needs the URL of the main BMS.',
    ),
    ['sourceURL'],
  ),
);
export type RightsDeclarationInput = v.InferOutput<typeof rightsDeclarationSchema>;

export interface RightsDeclarationView {
  id: string;
  role: (typeof RIGHTS_ROLES)[number];
  uses: Record<RightsUse, boolean>;
  sourceURL: string | null;
  termsVersion: string;
  declaredBy: string;
  publisherId: string;
  declaredAt: string;
}

export type DeclarationRow = typeof rightsDeclarations.$inferSelect;

export function declarationView(row: DeclarationRow): RightsDeclarationView {
  return {
    id: row.id,
    role: row.role,
    uses: JSON.parse(row.usesJSON) as Record<RightsUse, boolean>,
    sourceURL: row.sourceURL,
    termsVersion: row.termsVersion,
    declaredBy: row.accountSub,
    publisherId: row.publisherId,
    declaredAt: new Date(row.declaredAt).toISOString(),
  };
}

export function makeRightsDeclaration(
  c: AppContext,
  actor: Actor,
  draft: { id: string; publisherId: string },
  input: RightsDeclarationInput,
): DeclarationRow {
  const current = termsVersionOf(c);
  if (input.termsVersion !== current) {
    throw new Problem(409, 'terms-changed', `The terms changed; read version ${current} and declare again.`);
  }
  return {
    id: newId(c),
    draftId: draft.id,
    publisherId: draft.publisherId,
    accountSub: actor.sub,
    role: input.role,
    usesJSON: JSON.stringify(input.uses),
    sourceURL: input.role === 'addon-author' ? (input.sourceURL ?? null) : null,
    termsVersion: current,
    declaredAt: c.get('deps').now(),
  };
}

/** The declaration and its audit event, for the change of the draft that they come with. */
export function draftRightsRecords(c: AppContext, row: DeclarationRow): ChangeRecord[] {
  return [
    ChangeRecord.insert(c.env.DB, rightsDeclarations, row),
    auditRecord(c, {
      actorSub: row.accountSub,
      publisherId: row.publisherId,
      action: 'draft.rights.declare',
      targetId: row.draftId,
      detail: {
        declarationId: row.id,
        role: row.role,
        uses: JSON.parse(row.usesJSON) as Record<RightsUse, boolean>,
        termsVersion: row.termsVersion,
      },
    }),
  ];
}

/**
 * The uses a draft's rights settings need that the declaration does not grant: a draft may not ask for more than its
 * uploader declared. An undeclared draft lacks every use its settings turn on.
 */
export function missingRightsUses(
  declaration: Pick<RightsDeclarationView, 'uses'> | null,
  rights: Partial<Pick<Rights, RightsUse>> | undefined,
): RightsUse[] {
  return RIGHTS_USES.filter((use) => rights?.[use] === true && declaration?.uses[use] !== true);
}

/** The SQL condition that `missingRightsUses` finds nothing missing for the draft the SQL alias `draft` names. */
export const rightsDeclared = (draft: string) => `not exists (
  select 1 from json_each(${draft}.config_json, '$.rights') asked
  where asked.key in (${RIGHTS_USES.map((use) => `'${use}'`).join(', ')}) and asked.value = 1
    and json_extract((select r.uses_json from rights_declarations r where r.draft_id = ${draft}.id
                      order by r.declared_at desc, r.id desc limit 1), '$.' || asked.key) is not 1)`;

/** The draft's latest declaration, or null. Declarations are append-only: the latest one stands. */
export async function latestRightsDeclaration(c: RegistryData, draftId: string): Promise<RightsDeclarationView | null> {
  const [row] = await c
    .get('db')
    .select()
    .from(rightsDeclarations)
    .where(eq(rightsDeclarations.draftId, draftId))
    .orderBy(desc(rightsDeclarations.declaredAt), desc(rightsDeclarations.id))
    .limit(1);
  return row === undefined ? null : declarationView(row);
}

/** The role the latest published Release of an update's track was declared with. */
export interface PreviousRole {
  revision: number;
  role: RightsDeclarationView['role'];
}

export async function previousRoleOf(
  c: AppContext,
  draft: { distributionId: string | null },
): Promise<PreviousRole | undefined> {
  const row = await c.env.DB.prepare(
    `select r.revision, d.role from releases r join rights_declarations d on d.draft_id = r.draft_id
     where r.distribution_id = ? and r.state = 'published'
     order by r.revision desc, d.declared_at desc, d.id desc limit 1`,
  )
    .bind(draft.distributionId)
    .first<Row<'releases', 'revision'> & Row<'rights_declarations', 'role'>>();
  return row ?? undefined;
}
