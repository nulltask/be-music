import { desc, eq } from 'drizzle-orm';
import { auditStatement } from '../audit.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
import { rightsDeclarations } from '../db/schema.ts';
import { Problem } from '../http/problem.ts';
import { FINAL_DRAFT_STATES, loadDraftFor } from './drafts.ts';
import {
  declarationView,
  termsVersionOf,
  type DeclarationRow,
  type RightsDeclarationInput,
  type RightsDeclarationView,
} from './rights-model.ts';

export {
  DEFAULT_TERMS_VERSION,
  RIGHTS_USES,
  latestRightsDeclaration,
  missingRightsUses,
  rightsDeclarationSchema,
  termsVersionOf,
  type RightsDeclarationInput,
  type RightsDeclarationView,
  type RightsUse,
} from './rights-model.ts';

/** Every declaration of the draft, newest first, for the author and the audit. */
export async function listRightsDeclarations(
  c: AppContext,
  actor: Actor,
  draftId: string,
): Promise<RightsDeclarationView[]> {
  await loadDraftFor(c, actor, draftId);
  const rows = await c
    .get('db')
    .select()
    .from(rightsDeclarations)
    .where(eq(rightsDeclarations.draftId, draftId))
    .orderBy(desc(rightsDeclarations.declaredAt), desc(rightsDeclarations.id));
  return rows.map(declarationView);
}

/**
 * Records the uploader's rights declaration: their role, the uses granted, the terms version, the Account and the
 * Publisher, and when (docs/registry-spec.md section 10.1). A declaration does not change the draft's files, so it
 * leaves the generation alone.
 */
export async function declareRights(
  c: AppContext,
  actor: Actor,
  draftId: string,
  input: RightsDeclarationInput,
): Promise<RightsDeclarationView> {
  const { draft } = await loadDraftFor(c, actor, draftId);
  if (FINAL_DRAFT_STATES.has(draft.state)) {
    throw new Problem(409, 'invalid-state', `A ${draft.state} draft cannot change; start a new draft.`);
  }
  const current = termsVersionOf(c);
  if (input.termsVersion !== current) {
    throw new Problem(409, 'terms-changed', `The terms changed; read version ${current} and declare again.`);
  }
  const row: DeclarationRow = {
    id: newId(c),
    draftId,
    publisherId: draft.publisherId,
    accountSub: actor.sub,
    role: input.role,
    usesJSON: JSON.stringify(input.uses),
    // Only an add-on names a main package.
    sourceURL: input.role === 'addon-author' ? (input.sourceURL ?? null) : null,
    termsVersion: current,
    declaredAt: c.get('deps').now(),
  };
  const db = c.get('db');
  await db.batch([
    db.insert(rightsDeclarations).values(row),
    auditStatement(c, {
      actorSub: actor.sub,
      publisherId: draft.publisherId,
      action: 'draft.rights.declare',
      targetId: draftId,
      detail: { declarationId: row.id, role: row.role, uses: input.uses, termsVersion: current },
    }),
  ]);
  return declarationView(row);
}
