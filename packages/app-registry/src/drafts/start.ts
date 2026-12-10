import * as v from 'valibot';
import type { Actor, AppContext } from '../context.ts';
import { Problem } from '../http/problem.ts';
import { createDraft, draftView, loadDraftFor, type DraftView } from './drafts.ts';
import { addOnBaseForTrack } from './add-ons.ts';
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
  declareAfterUpload: v.optional(v.boolean()),
  addOnTrackId: v.optional(v.pipe(v.string(), v.uuid())),
  /** The terms of use the author saw beside the upload. */
  termsVersion: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
});

/**
 * Starts a draft from an upload (docs/registry-spec.md section 3.1). The browser declares the rights in its
 * registration form after upload. Other API callers can use the declaration they agreed to with the upload.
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
  const base = input.addOnTrackId === undefined ? null : await addOnBaseForTrack(c.env.DB, input.addOnTrackId);
  if (
    input.addOnTrackId !== undefined &&
    (base === null || base.add_on_policy === 'closed' || !input.declareAfterUpload)
  ) {
    throw new Problem(409, 'invalid-state', 'This track is not accepting add-on uploads.');
  }
  const created = await createDraft(
    c,
    actor,
    {
      publisherId: input.publisherId,
      ...(input.compilationId === undefined ? {} : { compilationId: input.compilationId }),
      ...(input.declareAfterUpload ? {} : { config: { rights: UPLOAD_RIGHTS_USES } }),
    },
    base?.release_id ?? null,
  );
  if (input.declareAfterUpload) return created;
  await declareRights(c, actor, created.id, { role: 'author', uses: UPLOAD_RIGHTS_USES, termsVersion: current });
  const { draft, publisher } = await loadDraftFor(c, actor, created.id);
  return draftView(c, draft, publisher);
}
