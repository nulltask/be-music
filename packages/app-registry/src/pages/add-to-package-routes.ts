import type { Hono } from 'hono';
import * as v from 'valibot';
import type { AppEnv } from '../context.ts';
import { Problem } from '../http/problem.ts';
import { packageCandidates, packageTargets } from '../packages/listing.ts';
import { loadPackageDraft, packageDraftPatchSchema, updatePackageDraft } from '../packages/packages.ts';
import type { PackageEntryInput } from '../packages/rules.ts';
import { addToPackageBody, addToPackageHeading } from './add-to-package-page.ts';
import { ADD_TO_PACKAGE_PATH } from './layout.ts';
import { changeEntries, packageForm, selectedReleases, toPatchEntries } from './package-routes.ts';
import { authorOrSignIn, frameFor, page, parse, text } from './page-kit.ts';

/** Putting the tracks selected in the track list into a Package (docs/registry-spec.md section 3.4). */
export function mountAddToPackagePages(pages: Hono<AppEnv>): void {
  // Where the track list sends its selection, to go into a new Package (`POST /packages`) or one there is.
  pages.get(ADD_TO_PACKAGE_PATH, async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const ids = selectedReleases(c.req.queries('release') ?? []);
    const frame = await frameFor(c, author.actor);
    const publisherId = frame.context?.current.id;
    const [tracks, targets] =
      publisherId === undefined
        ? [[], []]
        : await Promise.all([packageCandidates(c, publisherId, ids), packageTargets(c, publisherId)]);
    const body = addToPackageBody(frame.locale, { issuer: c.env.AUTH_ISSUER, context: frame.context, tracks, targets });
    return page(c, frame, addToPackageHeading(frame.locale), body);
  });

  pages.post(ADD_TO_PACKAGE_PATH, async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const form = await c.req.formData();
    const id = parse(v.pipe(v.string(), v.uuid()), text(form, 'packageId') ?? '');
    const releases = selectedReleases(form.getAll('release'));
    if (releases.length === 0) throw new Problem(422, 'invalid-body', 'Select at least one track.');
    return packageForm(c, id, async () => {
      const draft = await loadPackageDraft(c, author.actor, id);
      const entries = releases.reduce<PackageEntryInput[]>(
        (list, releaseId) => changeEntries(list, 'add', releaseId),
        draft.entries,
      );
      if (entries.length === draft.entries.length) return;
      const patch = parse(packageDraftPatchSchema, { entries: toPatchEntries(entries) });
      await updatePackageDraft(c, author.actor, id, draft.generation, patch);
    });
  });
}
