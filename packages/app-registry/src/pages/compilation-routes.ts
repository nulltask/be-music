import { serviceOrigins } from '@be-music/service-web-theme';
import type { Hono } from 'hono';
import * as v from 'valibot';
import { deliverOutbox } from '../api/v1-releases.ts';
import { readNativeCatalog, type CatalogTarget } from '../catalogs/build.ts';
import {
  compilationCreateSchema,
  compilationDraftPatchSchema,
  createCompilation,
  loadCompilation,
  loadCompilationDraft,
  publishCompilation,
  updateCompilationDraft,
  yankCompilation,
} from '../compilations/compilations.ts';
import {
  listMyCompilations,
  loadCompilationBySlug,
  loadPublisherBySlug,
  ownReleaseCandidates,
  releaseSummaries,
} from '../compilations/listing.ts';
import { grantCompilation, revokeCompilationGrant } from '../compilations/grants.ts';
import type { CompilationEntryInput } from '../compilations/rules.ts';
import { createDraft, draftConfigSchema } from '../drafts/drafts.ts';
import { listCompilationDrafts } from '../drafts/list.ts';
import { releaseOfDraft } from '../releases/publish.ts';
import { currentActor, type Actor, type AppContext, type AppEnv } from '../context.ts';
import { Problem } from '../http/problem.ts';
import { listMyPublishers } from '../publishers/organizations.ts';
import { compilationEditBody, compilationsBody, publicBody, type PublicPageInput } from './compilation-pages.ts';
import { compilationText } from './compilation-text.ts';
import { pageText } from './text.ts';
import { authorOrSignIn, frameFor, generationOf, idParam, page, parse, seeOther, text } from './page-kit.ts';

/**
 * A slug from the path. Compilation and Organization slugs are narrower, but an Artist's is its Accounts handle: up
 * to 64 characters without spaces or slashes, kept lowercase.
 */
export function slugParam(c: AppContext): string {
  const slug = decodeURIComponent(c.req.param('slug') ?? '');
  if (slug.length === 0 || slug.length > 64 || /[\s/\p{Cc}]/u.test(slug)) {
    throw new Problem(404, 'not-found', 'No such page.');
  }
  return slug.toLowerCase();
}

/** Where Be-Music Play confirms a follow (docs/registry-spec.md section 3.5). */
export const followURL = (c: AppContext, kind: string, id: string) =>
  new URL(`/library/add?type=${kind}&id=${id}`, serviceOrigins(new URL(c.req.url).hostname).play).href;

const origin = (c: AppContext) => c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin;

/** Runs a form's change and returns to the Compilation; one that changed meanwhile says so instead of failing. */
async function compilationForm(c: AppContext, id: string, change: () => Promise<unknown>): Promise<Response> {
  try {
    await change();
  } catch (error) {
    if (error instanceof Problem && error.code === 'generation-mismatch') {
      return seeOther(c, `/compilations/${id}/edit?notice=stale`);
    }
    throw error;
  }
  return seeOther(c, `/compilations/${id}/edit?notice=saved`);
}

/** The draft's entries after one change from the edit page: add, remove, or move one place up or down. */
export function changeEntries(
  entries: readonly CompilationEntryInput[],
  op: string,
  releaseId: string,
): CompilationEntryInput[] {
  const next = entries.map((entry) => ({ releaseId: entry.releaseId, chartIds: entry.chartIds }));
  const index = next.findIndex((entry) => entry.releaseId === releaseId);
  if (op === 'add') {
    if (index === -1) next.push({ releaseId, chartIds: null });
    return next;
  }
  if (index === -1) return next;
  if (op === 'remove') next.splice(index, 1);
  const swap = op === 'up' ? index - 1 : op === 'down' ? index + 1 : -1;
  if (swap >= 0 && swap < next.length) [next[index], next[swap]] = [next[swap]!, next[index]!];
  return next;
}

const toPatchEntries = (entries: readonly CompilationEntryInput[]) =>
  entries.map((entry) => ({
    releaseId: entry.releaseId,
    ...(entry.chartIds === null ? {} : { chartIds: [...entry.chartIds] }),
  }));

async function publicPage(c: AppContext, input: PublicPageInput) {
  const frame = await frameFor(c, await currentActor(c).catch(() => null));
  return page(c, frame, input.name, publicBody(frame.locale, input));
}

async function catalogEntries(c: AppContext, target: CatalogTarget) {
  const snapshot = await readNativeCatalog({ env: c.env, now: c.get('deps').now }, target);
  return snapshot?.entries ?? [];
}

/**
 * The Compilation author pages and the public pages of Artists, Organizations, Compilations and Tracks
 * (docs/registry-spec.md sections 3.4 and 3.5), on the same operations as the API.
 */
export function mountCompilationPages(pages: Hono<AppEnv>): void {
  pages.post('/drafts/:id/compilation-grant', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const form = await c.req.formData();
    const release = await releaseOfDraft(c, draftId);
    if (release === null || release.id !== text(form, 'releaseId')) {
      throw new Problem(404, 'not-found', 'No such page.');
    }
    const target = { scope: 'public_compilations' } as const;
    if (text(form, 'allow') === '1') await grantCompilation(c, author.actor, release.id, target);
    else await revokeCompilationGrant(c, author.actor, release.id, target);
    deliverOutbox(c);
    return seeOther(c, `/drafts/${draftId}?notice=saved`);
  });

  pages.get('/compilations', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const { actor } = author;
    const frame = await frameFor(c, actor);
    const [publishers, compilations] = await Promise.all([listMyPublishers(c, actor), listMyCompilations(c, actor)]);
    return page(
      c,
      frame,
      compilationText(frame.locale).compilations,
      compilationsBody(frame.locale, { publishers, compilations }),
    );
  });

  pages.post('/compilations', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const form = await c.req.formData();
    const input = parse(compilationCreateSchema, {
      ownerPublisherId: text(form, 'ownerPublisherId') ?? '',
      slug: text(form, 'slug') ?? '',
      title: text(form, 'title') ?? '',
      ...(text(form, 'visibility') === undefined ? {} : { visibility: text(form, 'visibility') }),
    });
    const compilation = await createCompilation(c, author.actor, input);
    return seeOther(c, `/compilations/${compilation.id}/edit`);
  });

  pages.get('/compilations/:id/edit', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const { actor } = author;
    const id = idParam(c);
    const draft = await loadCompilationDraft(c, actor, id);
    const compilation = await loadCompilation(c, actor, id);
    const [releases, candidates, uploads] = await Promise.all([
      releaseSummaries(
        c,
        draft.entries.map((entry) => entry.releaseId),
      ),
      ownReleaseCandidates(c, compilation.owner.id),
      listCompilationDrafts(c, id),
    ]);
    const notice = c.req.query('notice');
    const frame = await frameFor(c, actor);
    return page(
      c,
      frame,
      draft.title,
      compilationEditBody(frame.locale, {
        compilation,
        draft,
        releases,
        candidates,
        uploads,
        draftStates: pageText(frame.locale).states,
        ...(notice === 'saved' || notice === 'stale' ? { notice } : {}),
      }),
    );
  });

  // A registration under the Compilation's owner that joins the Compilation once published.
  pages.post('/compilations/:id/drafts', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const compilation = await loadCompilation(c, author.actor, id);
    const form = await c.req.formData();
    const title = text(form, 'title');
    const config = parse(draftConfigSchema, title === undefined ? {} : { track: { title } });
    const draft = await createDraft(c, author.actor, { publisherId: compilation.owner.id, compilationId: id, config });
    return seeOther(c, `/drafts/${draft.id}`);
  });

  pages.post('/compilations/:id/draft', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    const patch = parse(compilationDraftPatchSchema, {
      title: text(form, 'title') ?? '',
      description: text(form, 'description') ?? '',
      visibility: text(form, 'visibility') ?? '',
    });
    return compilationForm(c, id, () => updateCompilationDraft(c, author.actor, id, generationOf(form), patch));
  });

  pages.post('/compilations/:id/entries', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    const op = parse(v.picklist(['add', 'remove', 'up', 'down']), text(form, 'op') ?? '');
    const releaseId = parse(
      v.pipe(v.string(), v.uuid()),
      (op === 'add' ? (text(form, 'releaseId') ?? text(form, 'ownReleaseId')) : text(form, 'releaseId')) ?? '',
    );
    const generation = generationOf(form);
    return compilationForm(c, id, async () => {
      const draft = await loadCompilationDraft(c, author.actor, id);
      const entries = changeEntries(draft.entries, op, releaseId);
      await updateCompilationDraft(c, author.actor, id, generation, { entries: toPatchEntries(entries) });
    });
  });

  pages.post('/compilations/:id/publish', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    return compilationForm(c, id, async () => {
      await publishCompilation(c, author.actor, id, generationOf(form));
      deliverOutbox(c);
    });
  });

  pages.post('/compilations/:id/take-down', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    return compilationForm(c, id, async () => {
      await yankCompilation(c, author.actor, id);
      deliverOutbox(c);
    });
  });

  pages.get('/compilations/:slug', async (c) => {
    const actor: Actor | null = await currentActor(c).catch(() => null);
    const { compilation } = await loadCompilationBySlug(c, actor, slugParam(c));
    if (compilation.state !== 'published' || compilation.currentEdition === null) {
      // An editor reaches an unpublished Compilation's page; send them to where it can be published.
      return seeOther(c, `/compilations/${compilation.id}/edit`);
    }
    return publicPage(c, {
      kind: 'compilation',
      id: compilation.id,
      name: compilation.title,
      description: compilation.description,
      edition: compilation.currentEdition.revision,
      followURL: followURL(c, 'compilation', compilation.id),
      catalogURL: compilation.catalogURL!,
      bemuseURL: compilation.bemuseURL!,
      entries: await catalogEntries(c, { kind: 'compilation', id: compilation.id }),
    });
  });

  for (const kind of ['artist', 'organization'] as const) {
    pages.get(`/${kind}s/:slug`, async (c) => {
      const publisher = await loadPublisherBySlug(c, kind, slugParam(c));
      return publicPage(c, {
        kind,
        id: publisher.id,
        name: publisher.name,
        followURL: followURL(c, kind, publisher.id),
        catalogURL: `${origin(c)}/v1/catalogs/${kind}/${publisher.id}`,
        bemuseURL: `${origin(c)}/bemuse/${kind}s/${publisher.id}/index.json`,
        entries: await catalogEntries(c, { kind, id: publisher.id }),
      });
    });
  }

  pages.get('/tracks/:id', async (c) => {
    const id = idParam(c);
    const snapshot = await readNativeCatalog({ env: c.env, now: c.get('deps').now }, { kind: 'track', id });
    if (snapshot === undefined) throw new Problem(404, 'not-found', 'The Track does not exist.');
    return publicPage(c, {
      kind: 'track',
      id,
      name: snapshot.target.name,
      followURL: followURL(c, 'track', id),
      catalogURL: `${origin(c)}/v1/catalogs/track/${id}`,
      entries: snapshot.entries,
    });
  });
}
