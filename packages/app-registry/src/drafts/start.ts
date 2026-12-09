import * as v from 'valibot';
import type { Actor, AppContext } from '../context.ts';
import { Problem } from '../http/problem.ts';
import { createDraft, draftView, loadDraftFor, type DraftView } from './drafts.ts';
import { declareRights } from './rights.ts';
import { termsVersionOf, type RightsUse } from './rights-model.ts';

/**
 * What an upload grants unless the author changes it on the draft page: playing in the browser, and the conversions
 * and previews that playing needs. Distributing the original files and delivering to other players stay off.
 */
export const UPLOAD_RIGHTS_USES: Record<RightsUse, boolean> = {
  originalDownload: false,
  webPlayback: true,
  derivatives: true,
  bemuseDistribution: false,
};

export const registrationStartSchema = v.strictObject({
  publisherId: v.pipe(v.string(), v.uuid()),
  /** The Compilation of the same Publisher that the Release joins once the draft is published. */
  compilationId: v.optional(v.pipe(v.string(), v.uuid())),
  /** The terms of use the author saw beside the upload. */
  termsVersion: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
});

/**
 * Starts a registration from its upload (docs/registry-spec.md section 3.1): a draft with no name yet, which the
 * scan fills in from the charts, and the uploader's declaration under the terms shown beside the upload. Uploading
 * is the agreement: the declaration says they are the author and grants {@link UPLOAD_RIGHTS_USES}, and the draft
 * page lets them say otherwise before anything is published.
 */
export async function startRegistration(
  c: AppContext,
  actor: Actor,
  input: v.InferOutput<typeof registrationStartSchema>,
): Promise<DraftView> {
  const current = termsVersionOf(c);
  if (input.termsVersion !== current) {
    throw new Problem(409, 'terms-changed', `The terms changed; read version ${current} and upload again.`);
  }
  const created = await createDraft(c, actor, {
    publisherId: input.publisherId,
    ...(input.compilationId === undefined ? {} : { compilationId: input.compilationId }),
    config: { rights: UPLOAD_RIGHTS_USES },
  });
  await declareRights(c, actor, created.id, { role: 'author', uses: UPLOAD_RIGHTS_USES, termsVersion: current });
  const { draft, publisher } = await loadDraftFor(c, actor, created.id);
  return draftView(c, draft, publisher);
}
