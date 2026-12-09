import type { Hono } from 'hono';
import * as v from 'valibot';
import { deliverOutbox } from '../api/v0-releases.ts';
import {
  compilationCreateSchema,
  compilationDraftPatchSchema,
  createCompilation,
  loadCompilation,
  loadCompilationDraft,
  publishCompilation,
  searchCompilations,
  updateCompilationDraft,
  yankCompilation,
} from '../compilations/compilations.ts';
import { listMyCompilations, ownReleaseCandidates, releaseSummaries } from '../compilations/listing.ts';
import { grantCompilation, revokeCompilationGrant } from '../compilations/grants.ts';
import { createCompilationPreview } from '../compilations/preview.ts';
import type { CompilationEntryInput } from '../compilations/rules.ts';
import { createDraft, draftConfigSchema } from '../drafts/drafts.ts';
import { listCompilationDrafts } from '../drafts/list.ts';
import { releaseOfDraft } from '../releases/publish.ts';
import { currentActor, type AppContext, type AppEnv } from '../context.ts';
import { Problem } from '../http/problem.ts';
import { compilationListBody } from './browse-pages.ts';
import { listState, parseList, visitor } from './browse-routes.ts';
import { browseText } from './browse-text.ts';
import { REGISTRATIONS_PATH } from './layout.ts';
import { compilationEditBody, compilationsBody } from './compilation-pages.ts';
import { compilationText } from './compilation-text.ts';
import { pageText } from './text.ts';
import {
  authorOrSignIn,
  confirmTakeDown,
  frameFor,
  generationOf,
  idParam,
  page,
  parse,
  seeOther,
  text,
} from './page-kit.ts';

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

/**
 * The Compilation pages (docs/registry-spec.md sections 3.4 and 3.5), on the same operations as the API: the public
 * list, and the author pages with the signed-in Account's own list.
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
    const frame = await frameFor(c, await visitor(c));
    const result = await searchCompilations(c, parseList(c));
    return page(
      c,
      frame,
      compilationText(frame.locale).compilations,
      compilationListBody(frame.locale, { ...listState(c, result.nextCursor), items: result.items }),
    );
  });

  // The author's own list, apart from the public one: what the Publisher they act as registered, and the form to add.
  pages.get(`${REGISTRATIONS_PATH}/compilations`, async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const frame = await frameFor(c, author.actor);
    return page(
      c,
      frame,
      browseText(frame.locale).mine.compilations,
      compilationsBody(frame.locale, {
        context: frame.context,
        compilations: await listMyCompilations(c, author.actor, frame.context?.current.id),
      }),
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
  // The edit page's frame of Be-Music Play's embed: a fresh preview link each time the frame loads, as the draft page's
  // does. Signed out, the frame answers 404 rather than framing Accounts.
  pages.get('/compilations/:id/preview-embed', async (c) => {
    const actor = await currentActor(c);
    if (actor === null) throw new Problem(404, 'not-found', 'No such Compilation.');
    const preview = await createCompilationPreview(c, actor, idParam(c));
    c.header('cache-control', 'private, no-store');
    return c.redirect(preview.embedURL, 302);
  });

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
    confirmTakeDown(await c.req.formData());
    return compilationForm(c, id, async () => {
      await yankCompilation(c, author.actor, id);
      deliverOutbox(c);
    });
  });
}
