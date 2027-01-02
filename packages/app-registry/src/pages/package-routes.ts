import type { Hono } from 'hono';
import { PACKAGE_VISIBILITIES } from '../db/schema.ts';
import * as v from 'valibot';
import { deliverOutbox } from '../api/v0-releases.ts';
import {
  packageCreateSchema,
  packageDraftPatchSchema,
  createPackage,
  loadPackage,
  loadPackageDraft,
  publishPackage,
  searchPackages,
  updatePackageDraft,
  yankPackage,
  changePackageVisibility,
} from '../packages/packages.ts';
import { listMyPackages, ownReleaseCandidates, releaseSummaries, suggestReleases } from '../packages/listing.ts';
import { grantPackage, revokePackageGrant } from '../packages/grants.ts';
import { createPackagePreview } from '../packages/preview.ts';
import type { PackageEntryInput } from '../packages/rules.ts';
import { publisherAllows } from '../drafts/access.ts';
import { listPackageDrafts } from '../drafts/list.ts';
import { termsVersionOf } from '../drafts/rights.ts';
import { releaseOfDraft } from '../releases/publish.ts';
import { MAX_BULK_RELEASES } from '../releases/visibility.ts';
import { currentActor, type AppContext, type AppEnv } from '../context.ts';
import { Problem } from '../http/problem.ts';
import { packageListBody } from './browse-pages.ts';
import { listState, packageRowItems, parseList, visitor } from './browse-routes.ts';
import { transferCounts } from '../transfers/transfers.ts';
import { browseText } from './browse-text.ts';
import { STUDIO_PATH } from './layout.ts';
import { packageEditBody, packagesBody, releaseSuggestion } from './package-pages.ts';
import { TAKEN_DOWN_PARAM } from './taken-down.ts';
import { packageText } from './package-text.ts';
import { pageText } from './text.ts';
import {
  authorOrSignIn,
  confirmTakeDown,
  visibilityOf,
  frameFor,
  generationOf,
  idParam,
  localeOf,
  listFrame,
  page,
  parse,
  seeOther,
  text,
  UUID,
} from './page-kit.ts';

/** Runs a form's change and returns to the Package; one that changed meanwhile says so instead of failing. */
export async function packageForm(c: AppContext, id: string, change: () => Promise<unknown>): Promise<Response> {
  try {
    await change();
  } catch (error) {
    if (error instanceof Problem && error.code === 'generation-mismatch') {
      return seeOther(c, `/packages/${id}/edit?notice=stale`);
    }
    throw error;
  }
  return seeOther(c, `/packages/${id}/edit?notice=saved`);
}

/** The draft's entries after one change from the edit page: add, remove, or move to another entry’s position. */
export function changeEntries(
  entries: readonly PackageEntryInput[],
  op: string,
  releaseId: string,
  targetId?: string,
): PackageEntryInput[] {
  const next = entries.map((entry) => ({ releaseId: entry.releaseId, chartIds: entry.chartIds }));
  const index = next.findIndex((entry) => entry.releaseId === releaseId);
  if (op === 'add') {
    if (index === -1) next.push({ releaseId, chartIds: null });
    return next;
  }
  if (index === -1) return next;
  if (op === 'move') {
    const target = next.findIndex((entry) => entry.releaseId === targetId);
    if (target >= 0) next.splice(target, 0, next.splice(index, 1)[0]!);
    return next;
  }
  if (op === 'remove') next.splice(index, 1);
  const swap = op === 'up' ? index - 1 : op === 'down' ? index + 1 : -1;
  if (swap >= 0 && swap < next.length) [next[index], next[swap]] = [next[swap]!, next[index]!];
  return next;
}

/** The Releases the track list selected, as a link or a form names them, in the list's order. */
export function selectedReleases(values: readonly unknown[]): string[] {
  const ids = [...new Set(values.filter((id): id is string => typeof id === 'string' && UUID.test(id)))];
  if (ids.length > MAX_BULK_RELEASES)
    throw new Problem(422, 'invalid-body', `Choose at most ${MAX_BULK_RELEASES} tracks at a time.`);
  return ids;
}

export const toPatchEntries = (entries: readonly PackageEntryInput[]) =>
  entries.map((entry) => ({
    releaseId: entry.releaseId,
    ...(entry.chartIds === null ? {} : { chartIds: [...entry.chartIds] }),
  }));

/**
 * The Package pages (docs/registry-spec.md sections 3.4 and 3.5), on the same operations as the API: the public
 * list, and the author pages with the signed-in Account's own list.
 */
export function mountPackagePages(pages: Hono<AppEnv>): void {
  pages.post('/drafts/:id/package-grant', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const form = await c.req.formData();
    const release = await releaseOfDraft(c, draftId);
    if (release === null || release.id !== text(form, 'releaseId')) {
      throw new Problem(404, 'not-found', 'No such page.');
    }
    const target = { scope: 'public_packages' } as const;
    if (text(form, 'allow') === '1') await grantPackage(c, author.actor, release.id, target);
    else await revokePackageGrant(c, author.actor, release.id, target);
    deliverOutbox(c);
    return seeOther(c, `/drafts/${draftId}?notice=saved`);
  });

  pages.get('/packages', async (c) => {
    const frame = await frameFor(c, await visitor(c));
    const result = await searchPackages(c, parseList(c), true);
    const items = await packageRowItems(c, result.items);
    return page(
      c,
      listFrame(c, frame, '/packages', browseText(frame.locale).packagesLead),
      packageText(frame.locale).packages,
      packageListBody(frame.locale, {
        ...listState(c, result.nextCursor),
        items,
        total: result.total!,
        page: result.page!,
        pages: result.pages!,
        previousCursor: result.previousCursor!,
      }),
    );
  });

  // The author's own list, apart from the public one: what the Publisher they act as registered, and the form to add.
  pages.get(`${STUDIO_PATH}/packages`, async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const frame = await frameFor(c, author.actor);
    const takenDown = c.req.query(TAKEN_DOWN_PARAM) === '1';
    const [list, transfers] = await Promise.all([
      listMyPackages(c, author.actor, {
        publisherId: frame.context?.current.id,
        cursor: c.req.query('cursor') || undefined,
        takenDown,
      }),
      transferCounts(c, author.actor),
    ]);
    return page(
      c,
      frame,
      browseText(frame.locale).mine.packages,
      packagesBody(frame.locale, {
        issuer: c.env.AUTH_ISSUER,
        context: frame.context,
        list,
        takenDown,
        transfers,
      }),
    );
  });

  pages.post('/packages', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const form = await c.req.formData();
    const input = parse(packageCreateSchema, {
      ownerPublisherId: text(form, 'ownerPublisherId') ?? '',
      slug: text(form, 'slug'),
      title: text(form, 'title') ?? '',
      ...(text(form, 'visibility') === undefined ? {} : { visibility: text(form, 'visibility') }),
    });
    const entries = selectedReleases(form.getAll('release')).map((releaseId) => ({ releaseId, chartIds: null }));
    const pkg = await createPackage(c, author.actor, input, entries);
    return seeOther(c, `/packages/${pkg.id}/edit`);
  });

  pages.get('/packages/:id/edit', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const { actor } = author;
    const id = idParam(c);
    const draft = await loadPackageDraft(c, actor, id);
    const pkg = await loadPackage(c, actor, id);
    const [releases, candidates, uploads, publisher] = await Promise.all([
      releaseSummaries(
        c,
        draft.entries.map((entry) => entry.releaseId),
      ),
      ownReleaseCandidates(c, pkg.owner.id),
      listPackageDrafts(c, id),
      publisherAllows(c, actor, pkg.owner.id, 'publish'),
    ]);
    const notice = c.req.query('notice');
    const frame = await frameFor(c, actor);
    return page(
      c,
      frame,
      draft.title,
      packageEditBody(frame.locale, {
        issuer: c.env.AUTH_ISSUER,
        package: pkg,
        draft,
        releases,
        candidates,
        uploads,
        mayPublish: publisher !== undefined,
        locale: frame.locale,
        termsVersion: termsVersionOf(c),
        draftStates: pageText(frame.locale).states,
        ...(notice === 'saved' || notice === 'stale' ? { notice } : {}),
      }),
    );
  });

  // The edit page's frame of Be-Music Play's embed: a fresh preview link each time the frame loads, as the draft page's
  // does. Signed out, the frame answers 404 rather than framing Accounts.
  pages.get('/packages/:id/preview-embed', async (c) => {
    const actor = await currentActor(c);
    if (actor === null) throw new Problem(404, 'not-found', 'No such Package.');
    const preview = await createPackagePreview(c, actor, idParam(c));
    c.header('cache-control', 'private, no-store');
    return c.redirect(preview.embedURL, 302);
  });

  // What the entries' field suggests as its author types a title or an artist (client/suggest.ts).
  pages.get('/packages/:id/release-suggestions', async (c) => {
    const actor = await currentActor(c);
    if (actor === null) throw new Problem(404, 'not-found', 'No such Package.');
    await loadPackageDraft(c, actor, idParam(c));
    const releases = await suggestReleases(c, c.req.query('q') ?? '');
    c.header('cache-control', 'private, no-store');
    return c.json({ items: releases.map((release) => releaseSuggestion(localeOf(c), release, c.env.AUTH_ISSUER)) });
  });

  pages.post('/packages/:id/draft', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    const patch = parse(packageDraftPatchSchema, {
      title: text(form, 'title') ?? '',
      description: text(form, 'description') ?? '',
      // A published Package's form leaves it out: its visibility changes on its own.
      ...(form.has('visibility') ? { visibility: text(form, 'visibility') ?? '' } : {}),
    });
    return packageForm(c, id, () => updatePackageDraft(c, author.actor, id, generationOf(form), patch));
  });

  pages.post('/packages/:id/entries', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    const op = parse(v.picklist(['add', 'remove', 'up', 'down', 'move']), text(form, 'op') ?? '');
    const named =
      (op === 'add' ? (text(form, 'releaseId') ?? text(form, 'ownReleaseId')) : text(form, 'releaseId')) ?? '';
    // Without the page's script a title may arrive in place of an ID: it stands for the one Release it finds.
    const found = op === 'add' && !UUID.test(named) ? await suggestReleases(c, named, 2) : [];
    const releaseId = parse(v.pipe(v.string(), v.uuid()), found.length === 1 ? found[0]!.id : named);
    const generation = generationOf(form);
    return packageForm(c, id, async () => {
      const draft = await loadPackageDraft(c, author.actor, id);
      const targetId = op === 'move' ? parse(v.pipe(v.string(), v.uuid()), text(form, 'targetId')) : undefined;
      const entries = changeEntries(draft.entries, op, releaseId, targetId);
      await updatePackageDraft(c, author.actor, id, generation, { entries: toPatchEntries(entries) });
    });
  });

  pages.post('/packages/:id/publish', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    return packageForm(c, id, async () => {
      await publishPackage(c, author.actor, id, generationOf(form));
      deliverOutbox(c);
    });
  });

  pages.post('/packages/:id/visibility', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const visibility = visibilityOf(await c.req.formData(), PACKAGE_VISIBILITIES);
    return packageForm(c, id, async () => {
      await changePackageVisibility(c, author.actor, id, visibility);
      deliverOutbox(c);
    });
  });

  pages.post('/packages/:id/take-down', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    confirmTakeDown(await c.req.formData());
    return packageForm(c, id, async () => {
      await yankPackage(c, author.actor, id);
      deliverOutbox(c);
    });
  });
}
