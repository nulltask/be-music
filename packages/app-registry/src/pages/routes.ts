import { localeFromCookie, resolveLocale, type Locale } from '@be-music/service-web-theme';
import { html } from '@be-music/service-web-theme/server';
import { Hono } from 'hono';
import * as v from 'valibot';
import { currentActor, type Actor, type AppContext, type AppEnv } from '../context.ts';
import {
  createDraft,
  draftConfigSchema,
  draftView,
  loadDraftFor,
  updateDraftConfig,
  type DraftConfig,
} from '../drafts/drafts.ts';
import { loadJob } from '../drafts/inventory.ts';
import { cancelJob, loadScanReport, retryJob } from '../drafts/jobs.ts';
import { listMyDrafts } from '../drafts/list.ts';
import { declareRights, rightsDeclarationSchema, RIGHTS_USES } from '../drafts/rights.ts';
import { listDraftUploads } from '../drafts/uploads.ts';
import { Problem } from '../http/problem.ts';
import { ensureArtist } from '../publishers/artists.ts';
import { listMyPublishers } from '../publishers/organizations.ts';
import { dispatchJob } from '../jobs/dispatch.ts';
import { createPreview } from '../prepare/preview.ts';
import { loadPrepared, startPrepare } from '../prepare/start.ts';
import { deliverOutbox } from '../api/v1-releases.ts';
import { decideReport, decisionSchema, isModerator, listReports, requireModerator } from '../moderation/moderation.ts';
import { publishDraft, publishSchema, releaseOfDraft, yankRelease } from '../releases/publish.ts';
import { adminBody } from './admin-pages.ts';
import { CLIENT_JS, CLIENT_JS_HASH } from './client.generated.ts';
import { draftBody, draftPageRefreshes, draftsBody, signInBody, type DraftPageInput } from './draft-pages.ts';
import { pageHeaders, renderPage, type PageFrame } from './layout.ts';
import { pageText } from './text.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function localeOf(c: AppContext): Locale {
  return resolveLocale({
    query: c.req.query('lang'),
    cookie: localeFromCookie(c.req.header('cookie') ?? null),
    acceptLanguage: c.req.header('accept-language'),
  });
}

function idParam(c: AppContext): string {
  const id = c.req.param('id') ?? '';
  if (!UUID.test(id)) throw new Problem(404, 'not-found', 'No such page.');
  return id;
}

/** The frame of a page for the signed-in Account: its Artist names it in the header. */
async function frameFor(c: AppContext, actor: Actor | null, extra: Partial<PageFrame> = {}): Promise<PageFrame> {
  let account: PageFrame['account'];
  if (actor !== null) {
    try {
      const artist = actor.anonymous ? undefined : await ensureArtist(c, actor);
      account =
        artist === undefined
          ? { handle: actor.sub, displayName: actor.sub, anonymous: true }
          : { handle: artist.slug, displayName: artist.displayName, anonymous: false };
    } catch {
      // Accounts did not answer: the page still works, the header just shows no name.
      account = { handle: '', displayName: '', anonymous: actor.anonymous };
    }
  }
  return {
    locale: localeOf(c),
    requestURL: c.req.url,
    account,
    buildInfo:
      c.env.BUILD_REVISION === undefined
        ? undefined
        : { revision: c.env.BUILD_REVISION, builtAt: c.env.BUILD_TIMESTAMP ?? '' },
    ...extra,
  };
}

const page = (c: AppContext, frame: PageFrame, title: string, body: Parameters<typeof renderPage>[2], status = 200) =>
  c.body(renderPage(frame, title, body), status as 200, pageHeaders(frame.requestURL));

const seeOther = (c: AppContext, location: string) => c.redirect(location, 303);

/** A signed-in Account that may author, or the sign-in page; forms come back here after signing in. */
async function authorOrSignIn(c: AppContext): Promise<{ actor: Actor } | { response: Response }> {
  const actor = await currentActor(c);
  if (actor !== null && !actor.anonymous) return { actor };
  const frame = await frameFor(c, actor);
  return { response: page(c, frame, pageText(frame.locale).signIn, signInBody(frame.locale, actor !== null), 200) };
}

const text = (form: FormData, name: string): string | undefined => {
  const value = form.get(name);
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
};

/** A form value as the API would take it, or 400 with the same issues the API reports. */
function parse<const Schema extends v.GenericSchema>(schema: Schema, value: unknown): v.InferOutput<Schema> {
  const result = v.safeParse(schema, value);
  if (!result.success) {
    throw new Problem(
      400,
      'invalid-body',
      'Some fields are not valid.',
      result.issues.map((issue) => ({ path: v.getDotPath(issue) ?? '', message: issue.message })),
    );
  }
  return result.output;
}

const generationOf = (form: FormData) => {
  const generation = Number(form.get('generation'));
  if (!Number.isSafeInteger(generation) || generation < 1) throw new Problem(400, 'invalid-body', 'No generation.');
  return generation;
};

/** Runs a form's change and returns to the draft; a draft that changed meanwhile says so instead of failing. */
async function draftForm(c: AppContext, draftId: string, change: () => Promise<unknown>): Promise<Response> {
  try {
    await change();
  } catch (error) {
    if (error instanceof Problem && error.code === 'generation-mismatch') {
      return seeOther(c, `/drafts/${draftId}?notice=stale`);
    }
    throw error;
  }
  return seeOther(c, `/drafts/${draftId}?notice=saved`);
}

/**
 * The author pages (docs/registry-spec.md section 3.1), rendered on the server; the only script is the upload. Forms
 * post to the same paths the pages live under and call the same operations as the API, with its checks.
 */
export function createPages() {
  const pages = new Hono<AppEnv>();

  pages.get('/assets/client.js', (c) =>
    c.body(CLIENT_JS, 200, {
      'content-type': 'text/javascript; charset=utf-8',
      // The page asks for it by content hash (`?v=`), so a deployed change is fetched at once.
      'cache-control': c.req.query('v') === CLIENT_JS_HASH ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff',
    }),
  );

  pages.get('/', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const { actor } = author;
    const frame = await frameFor(c, actor);
    const [publishers, drafts] = await Promise.all([listMyPublishers(c, actor), listMyDrafts(c, actor)]);
    return page(c, frame, pageText(frame.locale).drafts, draftsBody(frame.locale, { publishers, drafts }));
  });

  pages.post('/drafts', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const form = await c.req.formData();
    const title = text(form, 'title');
    const input = parse(v.strictObject({ publisherId: v.pipe(v.string(), v.uuid()), config: draftConfigSchema }), {
      publisherId: text(form, 'publisherId') ?? '',
      config: title === undefined ? {} : { track: { title } },
    });
    const draft = await createDraft(c, author.actor, input);
    return seeOther(c, `/drafts/${draft.id}`);
  });

  pages.get('/drafts/:id', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const { actor } = author;
    const { draft, publisher } = await loadDraftFor(c, actor, idParam(c));
    const view = await draftView(c, draft, publisher);
    const [uploads, job, report, prepared, release] = await Promise.all([
      listDraftUploads(c, actor, draft.id),
      view.latestJob === null ? null : loadJob(c, actor, view.latestJob.id),
      loadScanReport(c, actor, draft.id).then(
        ({ report }) => report,
        () => null,
      ),
      view.state === 'READY'
        ? loadPrepared(c, actor, draft.id).then(
            ({ summary }) => summary,
            () => null,
          )
        : null,
      view.state === 'PUBLISHED' || view.state === 'YANKED' ? releaseOfDraft(c, draft.id) : null,
    ]);
    const notice = c.req.query('notice');
    const input: DraftPageInput = {
      draft: view,
      uploads,
      job,
      report,
      prepared,
      release,
      ...(notice === 'saved' || notice === 'stale' ? { notice } : {}),
    };
    const frame = await frameFor(c, actor, {
      clientScript: `/assets/client.js?v=${CLIENT_JS_HASH}`,
      ...(draftPageRefreshes(input) ? { refreshSeconds: 5 } : {}),
    });
    const t = pageText(frame.locale);
    return page(c, frame, view.config.track?.title ?? t.untitled, draftBody(frame.locale, input));
  });

  pages.post('/drafts/:id/information', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const form = await c.req.formData();
    const track: Record<string, string> = {};
    for (const name of ['title', 'artist', 'genre'] as const) {
      const value = text(form, name);
      if (value !== undefined) track[name] = value;
    }
    const patch = parse(draftConfigSchema, { track });
    return draftForm(c, draftId, () => updateDraftConfig(c, author.actor, draftId, generationOf(form), patch));
  });

  pages.post('/drafts/:id/rights', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const form = await c.req.formData();
    if (form.get('agree') !== '1') throw new Problem(400, 'invalid-body', 'Confirm the declaration first.');
    const ticked = new Set(form.getAll('uses'));
    const uses = Object.fromEntries(RIGHTS_USES.map((use) => [use, ticked.has(use)])) as Record<
      (typeof RIGHTS_USES)[number],
      boolean
    >;
    const declaration = parse(rightsDeclarationSchema, {
      role: text(form, 'role') ?? '',
      uses,
      termsVersion: text(form, 'termsVersion') ?? '',
      ...(text(form, 'sourceURL') === undefined ? {} : { sourceURL: text(form, 'sourceURL') }),
    });
    const optional = (name: string) => (text(form, name) === undefined ? {} : { [name]: text(form, name) });
    const patch: DraftConfig = parse(draftConfigSchema, {
      rights: {
        ...uses,
        ...optional('licenseExpression'),
        ...optional('licenseURL'),
        ...optional('attribution'),
      },
    });
    // The settings ask for exactly the uses declared, so a draft never asks for more than its uploader granted.
    return draftForm(c, draftId, async () => {
      await updateDraftConfig(c, author.actor, draftId, generationOf(form), patch);
      await declareRights(c, author.actor, draftId, declaration);
    });
  });

  pages.post('/drafts/:id/prepare', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const form = await c.req.formData();
    return draftForm(c, draftId, async () => {
      const job = await startPrepare(c, author.actor, draftId, generationOf(form));
      dispatchJob(c, job.id);
    });
  });

  // A fresh link each time: the page never holds one that could expire while it is open.
  pages.post('/drafts/:id/try', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const preview = await createPreview(c, author.actor, idParam(c));
    return seeOther(c, preview.playURL);
  });

  pages.post('/drafts/:id/publish', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const form = await c.req.formData();
    const { visibility } = parse(publishSchema, { visibility: text(form, 'visibility') ?? '' });
    return draftForm(c, draftId, async () => {
      await publishDraft(c, author.actor, draftId, generationOf(form), visibility);
      deliverOutbox(c);
    });
  });

  pages.post('/drafts/:id/take-down', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = idParam(c);
    const form = await c.req.formData();
    const release = await releaseOfDraft(c, draftId);
    if (release === null || release.id !== text(form, 'releaseId'))
      throw new Problem(404, 'not-found', 'No such page.');
    await yankRelease(c, author.actor, release.id, undefined);
    deliverOutbox(c);
    return seeOther(c, `/drafts/${draftId}?notice=saved`);
  });

  // The moderators' queue (section 10.1); anyone else finds no such page.
  pages.get('/admin', async (c) => {
    const actor = await currentActor(c);
    if (!isModerator(c.env, actor)) throw new Problem(404, 'not-found', 'No such page.');
    const frame = await frameFor(c, actor);
    return page(c, frame, pageText(frame.locale).admin.heading, adminBody(frame.locale, await listReports(c, {})));
  });

  pages.post('/admin/reports/:id/decision', async (c) => {
    const actor = await requireModerator(c);
    const form = await c.req.formData();
    const input = parse(decisionSchema, {
      decision: text(form, 'decision') ?? '',
      ...(text(form, 'note') === undefined ? {} : { note: text(form, 'note') }),
    });
    await decideReport(c, actor, idParam(c), input);
    deliverOutbox(c);
    return seeOther(c, '/admin');
  });

  pages.post('/jobs/:id/cancel', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const job = await cancelJob(c, author.actor, idParam(c));
    return seeOther(c, `/drafts/${job.draftId}`);
  });

  pages.post('/jobs/:id/retry', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const job = await retryJob(c, author.actor, idParam(c));
    dispatchJob(c, job.id);
    return seeOther(c, `/drafts/${job.draftId}`);
  });

  return pages;
}

/** A problem on a page, as a page: the same code and detail the API would answer with. */
export async function problemPage(c: AppContext, problem: Problem): Promise<Response> {
  const frame = await frameFor(c, await currentActor(c).catch(() => null));
  const title = problem.status === 404 ? (frame.locale === 'ja' ? '見つかりません' : 'Not found') : 'Error';
  return page(
    c,
    frame,
    title,
    html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${title}</h1>
      <p>${problem.message}</p>
      ${
        problem.issues === undefined
          ? ''
          : html`<ul class="text-sm">
              ${problem.issues.map((issue) => html`<li><code>${issue.path}</code> ${issue.message}</li>`)}
            </ul>`
      }
      <p class="text-muted-foreground text-sm"><code>${problem.code}</code> · ${c.get('requestId')}</p>
      <p><a href="/">${pageText(frame.locale).back}</a></p>
    </div>`,
    problem.status,
  );
}
