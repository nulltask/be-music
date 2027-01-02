import { searchCourses } from '../courses/courses.ts';
import { suggestReleases } from '../packages/listing.ts';
import { releaseSuggestion } from './package-pages.ts';
import type { Hono } from 'hono';
import { TABLE_VISIBILITIES } from '../db/schema.ts';
import { formFiles, identifyChartFiles } from '../charts/identify.ts';
import { currentActor, type Actor, type AppContext, type AppEnv } from '../context.ts';
import { Problem } from '../http/problem.ts';
import { entriesNotListed, parseTableTSV } from '../tables/format.ts';
import { listedChartLinks } from '../browse/chart-links.ts';
import { mountTableDelivery, servedTablePage } from '../tables/serve.ts';
import {
  createTable,
  listMyTables,
  listTableRevisions,
  loadTable,
  loadTableDraft,
  publishTable,
  releaseEntries,
  searchTables,
  tableCreateSchema,
  tableDraftPatchSchema,
  updateTableDraft,
  yankTable,
  changeTableVisibility,
} from '../tables/tables.ts';
import { tableListBody } from './browse-pages.ts';
import { libraryAddURL, listState, parseList, visitor } from './browse-routes.ts';
import { browseText } from './browse-text.ts';
import { STUDIO_PATH } from './layout.ts';
import { tableEditBody, tableMeta, tablePublicBody, tablesBody, type TableEditInput } from './table-pages.ts';
import { TAKEN_DOWN_PARAM } from './taken-down.ts';
import { tableText } from './table-text.ts';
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
  publicFrame,
  parse,
  seeOther,
  text,
  UUID,
} from './page-kit.ts';

async function editPage(
  c: AppContext,
  actor: Actor,
  id: string,
  extra: Pick<TableEditInput, 'notice' | 'issues'> = {},
  status = 200,
) {
  const [table, draft, revisions] = await Promise.all([
    loadTable(c, actor, id),
    loadTableDraft(c, actor, id),
    listTableRevisions(c, actor, id),
  ]);
  const frame = await frameFor(c, actor);
  return page(
    c,
    frame,
    draft.name,
    tableEditBody(frame.locale, { issuer: c.env.AUTH_ISSUER, table, draft, revisions, ...extra }),
    status,
  );
}

/**
 * Runs a form's change and returns to the table. One that changed meanwhile says so; one the table cannot take
 * (an entry or Course it may not list, a field that is not valid) shows why on the edit page.
 */
async function tableForm(c: AppContext, actor: Actor, id: string, change: () => Promise<unknown>) {
  try {
    await change();
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    if (error.code === 'generation-mismatch') return seeOther(c, `/tables/${id}/edit?notice=stale`);
    if (['entry-not-allowed', 'invalid-body', 'invalid-state'].includes(error.code)) {
      const issues = error.issues?.map((issue) => `${issue.path}: ${issue.message}`) ?? [error.message];
      return editPage(c, actor, id, { issues }, error.status);
    }
    throw error;
  }
  return seeOther(c, `/tables/${id}/edit?notice=saved`);
}

/**
 * The difficulty table pages (docs/registry-spec.md section 3.7): the public list, the author pages with the
 * signed-in Account's own list, and the tables' own URLs.
 */
export function mountTablePages(pages: Hono<AppEnv>): void {
  mountTableDelivery(pages);

  // A table itself is served at `/tables/{slug}/`, the URL players and beatoraja add, so the list has a path of its
  // own; the author pages' earlier list leads there.
  pages.get('/tables', (c) => seeOther(c, `${STUDIO_PATH}/tables`));
  // A table's page for readers: its charts by level, with the tracks the Registry hosts linked and ready to try.
  // `/tables/{slug}/` stays the URL players add, the same for everyone.
  pages.get('/difficulty-tables/:slug{[a-z0-9-]+}', async (c) => {
    const actor = await visitor(c);
    const slug = c.req.param('slug');
    const served = await servedTablePage(c, slug).catch(async (error: unknown) => {
      // The table's ID leads to its page too.
      if (!UUID.test(slug)) throw error;
      return (await loadTable(c, actor, slug)).slug;
    });
    if (typeof served === 'string') return c.redirect(`/difficulty-tables/${served}`, 302);
    const frame = await frameFor(c, actor);
    return page(
      c,
      publicFrame(c, frame, tableMeta(frame.locale, served, served.table.visibility === 'public')),
      served.table.name,
      tablePublicBody(frame.locale, {
        issuer: c.env.AUTH_ISSUER,
        ...served,
        addURL: libraryAddURL(c, 'table', served.table.id),
        chartLinks: await listedChartLinks(c, served.entries),
      }),
    );
  });

  pages.get('/difficulty-tables', async (c) => {
    const frame = await frameFor(c, await visitor(c));
    const result = await searchTables(c, parseList(c));
    return page(
      c,
      listFrame(c, frame, '/difficulty-tables', browseText(frame.locale).tablesLead),
      tableText(frame.locale).tables,
      tableListBody(frame.locale, { ...listState(c, result.nextCursor), items: result.items }),
    );
  });

  // The author's own list, apart from the public one: what the Publisher they act as registered, and the form to add.
  pages.get(`${STUDIO_PATH}/tables`, async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const frame = await frameFor(c, author.actor);
    const takenDown = c.req.query(TAKEN_DOWN_PARAM) === '1';
    return page(
      c,
      frame,
      browseText(frame.locale).mine.tables,
      tablesBody(frame.locale, {
        issuer: c.env.AUTH_ISSUER,
        context: frame.context,
        list: await listMyTables(c, author.actor, { publisherId: frame.context?.current.id, takenDown }),
        takenDown,
      }),
    );
  });

  pages.post('/tables', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const form = await c.req.formData();
    const input = parse(tableCreateSchema, {
      ownerPublisherId: text(form, 'ownerPublisherId') ?? '',
      slug: text(form, 'slug'),
      name: text(form, 'name') ?? '',
      symbol: text(form, 'symbol') ?? '',
    });
    const table = await createTable(c, author.actor, input);
    return seeOther(c, `/tables/${table.id}/edit`);
  });

  pages.get('/tables/:id/edit', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const notice = c.req.query('notice');
    return editPage(c, author.actor, idParam(c), notice === 'saved' || notice === 'stale' ? { notice } : {});
  });

  pages.post('/tables/:id/draft', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    return tableForm(c, author.actor, id, async () => {
      const patch = parse(tableDraftPatchSchema, {
        name: text(form, 'name') ?? '',
        symbol: text(form, 'symbol') ?? '',
        visibility: text(form, 'visibility') ?? '',
        levelOrder: (text(form, 'levelOrder') ?? '').split(/\s+/).filter(Boolean),
        courseIds: (text(form, 'courseIds') ?? '').split(/\s+/).filter(Boolean),
        entries: parseTableTSV(typeof form.get('entries') === 'string' ? (form.get('entries') as string) : ''),
      });
      await updateTableDraft(c, author.actor, id, generationOf(form), patch);
    });
  });

  pages.get('/tables/:id/:kind{release-suggestions|course-suggestions}', async (c) => {
    const actor = await currentActor(c);
    if (!actor) throw new Problem(404, 'not-found', 'No such table.');
    await loadTableDraft(c, actor, idParam(c));
    c.header('cache-control', 'private, no-store');
    const q = c.req.query('q')?.trim().slice(0, 200);
    if (!q) return c.json({ items: [] });
    if (c.req.param('kind') === 'course-suggestions') {
      const { items } = await searchCourses(c, { q, limit: 8 });
      return c.json({
        items: items.map((course) => ({ id: course.id, label: course.name + ' · @' + course.owner.slug })),
      });
    }
    const releases = await suggestReleases(c, q);
    return c.json({ items: releases.map((release) => releaseSuggestion(localeOf(c), release, c.env.AUTH_ISSUER)) });
  });
  pages.post('/tables/:id/release', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    return tableForm(c, author.actor, id, async () => {
      const draft = await loadTableDraft(c, author.actor, id);
      const added = await releaseEntries(c, text(form, 'releaseId') ?? '', text(form, 'level') ?? '');
      const entries = [
        ...draft.entries.map(({ chartFingerprint: _chartFingerprint, ...entry }) => entry),
        ...entriesNotListed(draft.entries, added),
      ];
      await updateTableDraft(c, author.actor, id, generationOf(form), parse(tableDraftPatchSchema, { entries }));
    });
  });

  // Entries from chart files the Registry does not host, at one level.
  pages.post('/tables/:id/chart-files', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    return tableForm(c, author.actor, id, async () => {
      const draft = await loadTableDraft(c, author.actor, id);
      const level = text(form, 'level') ?? '';
      const identities = await identifyChartFiles(c, author.actor, formFiles(form));
      const added = entriesNotListed(draft.entries, identities).map(({ md5, sha256, title, artist }) => ({
        md5,
        sha256,
        level,
        title,
        ...(artist === undefined ? {} : { artist }),
      }));
      const entries = [...draft.entries.map(({ chartFingerprint: _chartFingerprint, ...entry }) => entry), ...added];
      await updateTableDraft(c, author.actor, id, generationOf(form), parse(tableDraftPatchSchema, { entries }));
    });
  });

  pages.post('/tables/:id/publish', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    return tableForm(c, author.actor, id, () => publishTable(c, author.actor, id, generationOf(form)));
  });

  pages.post('/tables/:id/visibility', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const visibility = visibilityOf(await c.req.formData(), TABLE_VISIBILITIES);
    return tableForm(c, author.actor, id, () => changeTableVisibility(c, author.actor, id, visibility));
  });

  pages.post('/tables/:id/take-down', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    confirmTakeDown(await c.req.formData());
    return tableForm(c, author.actor, id, () => yankTable(c, author.actor, id));
  });
}
