import type { Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { html, nothing, renderHTML } from '@be-music/service-web-theme/server';
import { eq } from 'drizzle-orm';
import type { AppEnv } from '../app.ts';
import { openDatabase, type Database } from '../db/client.ts';
import { profile } from '../db/schema.ts';
import {
  MAX_REASON_LENGTH,
  type ModerationAction,
  type ModerationSubject,
  type PlaySubject,
} from '../moderation/actions.ts';
import type { Moderation } from '../moderation/history.ts';
import { holdPlay, releasePlay } from '../moderation/plays.ts';
import { hideProfile, showProfile } from '../moderation/profiles.ts';
import {
  listHeld,
  listHistory,
  listOpenReports,
  listSuspended,
  type ModeratedSubject,
  type OpenReport,
  type QueuePage,
  type SuspendedPlayer,
} from '../moderation/queue.ts';
import { dismissReport, fileReport, hasOpenReport } from '../moderation/reports.ts';
import { liftSuspension, suspendPlayer } from '../moderation/suspension.ts';
import { ADMIN_PATH, courseRunHref, LINK, LocalTime, playerHref, scoreHref, Tag } from './components/basics.ts';
import {
  ActionButton,
  ActionForm,
  HistoryList,
  MODERATION_PATHS,
  subjectHref,
  subjectName,
} from './components/moderation.ts';
import { formatExScore, RULESET_LABELS } from './format.ts';
import type { Messages } from './i18n/index.ts';
import { Layout, PageHeader } from './layout.ts';
import { meta, notFound, pageMessages, withQuery, validOrigin } from './page.ts';
import type { PageContent } from './template.ts';

const VIEWS = ['open', 'held', 'suspended', 'history'] as const;
type View = (typeof VIEWS)[number];
const viewHref = (view: View): string => (view === 'open' ? ADMIN_PATH : `${ADMIN_PATH}?view=${view}`);

/** Takes a viewer's report of a subject, whose page is `href`. */
async function takeReport(
  c: Context<AppEnv>,
  db: Database,
  kind: ModerationSubject,
  id: string | undefined,
  href: string,
) {
  const viewer = c.get('viewer');
  if (!viewer || !validOrigin(c)) return c.body(null, 403);
  const body = await c.req.parseBody();
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!reason || reason.length > MAX_REASON_LENGTH) {
    const t = pageMessages(c).moderation;
    return c.text(reason ? t.reasonLong : t.reasonRequired, 400);
  }
  if (id === undefined || !(await fileReport(db, kind, id, viewer.userId, reason))) {
    return notFound(c, kind === 'player' ? 'player' : 'score');
  }
  if (c.req.header('accept') === 'application/json') return c.body(null, 204);
  return c.redirect(href, 303);
}

/** What a moderator's forms do about a play or a course run. */
const PLAY_ACTIONS = {
  hold: holdPlay,
  release: releasePlay,
} satisfies Partial<
  Record<ModerationAction, (db: Database, kind: PlaySubject, id: string, moderation: Moderation) => Promise<void>>
>;

/** What they do about a player. */
const PLAYER_ACTIONS = {
  'hide-profile': hideProfile,
  'show-profile': showProfile,
  suspend: suspendPlayer,
  'lift-suspension': liftSuspension,
} satisfies Partial<Record<ModerationAction, (db: Database, userId: string, moderation: Moderation) => Promise<void>>>;

/** The actions that take something away: they need a reason, from an open report or from the moderator. */
const REASONED: ReadonlySet<string> = new Set<ModerationAction>(['hold', 'hide-profile', 'suspend']);

/** The list an action is taken from, to go back to. */
const LIST_OF: Partial<Record<string, View>> = {
  release: 'held',
  'show-profile': 'held',
  'lift-suspension': 'suspended',
};

/** What the named action does to the subject; undefined for one that the subject does not take. */
function findAction(
  kind: ModerationSubject,
  action: unknown,
  reporter: unknown,
): ((db: Database, id: string, moderation: Moderation) => Promise<void>) | undefined {
  if (typeof action !== 'string') return undefined;
  if (action === 'dismiss') {
    if (typeof reporter !== 'string' || !reporter) return undefined;
    return (db, id, moderation) => dismissReport(db, kind, id, reporter, moderation);
  }
  if (kind === 'player') {
    return Object.hasOwn(PLAYER_ACTIONS, action) ? PLAYER_ACTIONS[action as keyof typeof PLAYER_ACTIONS] : undefined;
  }
  if (!Object.hasOwn(PLAY_ACTIONS, action)) return undefined;
  return (db, id, moderation) => PLAY_ACTIONS[action as keyof typeof PLAY_ACTIONS](db, kind, id, moderation);
}

/** A labelled value of an entry. */
const Fact = (label: string, value: PageContent) =>
  html`<div class="flex gap-2">
    <dt class="text-muted-foreground shrink-0">${label}</dt>
    <dd class="min-w-0">${value}</dd>
  </div>`;

/** An entry of a list: what it is about, `facts` of it, and what the moderator can do. */
function Entry(
  subject: ModeratedSubject,
  more: { facts?: PageContent; body?: PageContent; actions: PageContent },
  messages: Messages,
) {
  const t = messages.moderation;
  const name = subjectName(subject);
  return html`<section class="card gap-3 p-4">
    <div class="flex flex-wrap items-center gap-2 px-0">
      ${Tag({ children: t.kinds[subject.kind] })}
      <h2 class="min-w-0 font-medium [overflow-wrap:anywhere]">
        ${subject.closed ? name : html`<a class=${LINK} href=${subjectHref(subject)}>${name}</a>`}
      </h2>
      <span class="text-muted-foreground text-sm [overflow-wrap:anywhere]"
        >${subject.display_name}${
          subject.kind === 'player'
            ? nothing
            : html` · <a class=${LINK} href=${playerHref(subject.handle)}>@${subject.handle}</a>`
        }</span
      >
    </div>
    <dl class="flex flex-wrap gap-x-6 gap-y-1 text-sm">
      ${subject.played_at === null ? nothing : Fact(t.played, LocalTime({ at: subject.played_at }))}
      ${
        subject.ex_score === null || subject.note_count === null
          ? nothing
          : Fact(
              t.score,
              `${formatExScore(subject.ex_score, subject.note_count)} (${RULESET_LABELS[subject.played_ruleset!] ?? subject.played_ruleset})`,
            )
      }${more.facts ?? nothing}
    </dl>
    ${more.body ?? nothing}
    ${subject.closed ? html`<p class="text-muted-foreground text-sm">${t.closed}</p>` : nothing}${more.actions}
  </section>`;
}

function OpenReportEntry(report: OpenReport, messages: Messages) {
  const t = messages.moderation;
  const actions =
    report.kind === 'player'
      ? [ActionButton('hide-profile', t.hideProfile, 'destructive'), ActionButton('suspend', t.suspend, 'destructive')]
      : [ActionButton('hold', t.hold, 'destructive')];
  return Entry(
    report,
    {
      facts: html`${Fact(
        t.reporter,
        report.reporter_handle === null
          ? t.unknownReporter
          : html`<a class=${LINK} href=${playerHref(report.reporter_handle)}>@${report.reporter_handle}</a>`,
      )}${Fact(t.reported, LocalTime({ at: report.reported_at }))}`,
      body: html`<p class="bg-muted rounded-md p-3 text-sm break-words whitespace-pre-wrap">${report.reason}</p>`,
      actions: ActionForm({
        subject: report,
        fields: { reporter: report.reporter_id },
        children: html`${ActionButton('dismiss', t.dismiss)}${actions}`,
      }),
    },
    messages,
  );
}

const HeldEntry = (subject: ModeratedSubject, messages: Messages) =>
  Entry(
    subject,
    {
      actions: ActionForm({
        subject,
        children:
          subject.kind === 'player'
            ? ActionButton('show-profile', messages.moderation.showProfile)
            : ActionButton('release', messages.moderation.release),
      }),
    },
    messages,
  );

const SuspendedEntry = (player: SuspendedPlayer, messages: Messages) =>
  Entry(
    {
      ...player,
      kind: 'player',
      title: null,
      fingerprint: null,
      closed: 0,
      played_at: null,
      played_ruleset: null,
      ex_score: null,
      note_count: null,
    },
    {
      facts: Fact(messages.moderation.suspendedAt, LocalTime({ at: player.suspended_at })),
      actions: ActionForm({
        subject: { kind: 'player', id: player.id },
        children: ActionButton('lift-suspension', messages.moderation.liftSuspension),
      }),
    },
    messages,
  );

/** One page of a view, drawn. */
async function loadView(
  db: Database,
  view: View,
  page: number,
  messages: Messages,
): Promise<{ content: PageContent | undefined; more: boolean }> {
  const draw = <Item>({ items, more }: QueuePage<Item>, entry: (item: Item, messages: Messages) => PageContent) => ({
    content: items.length === 0 ? undefined : items.map((item) => entry(item, messages)),
    more,
  });
  switch (view) {
    case 'open':
      return draw(await listOpenReports(db, page), OpenReportEntry);
    case 'held':
      return draw(await listHeld(db, page), HeldEntry);
    case 'suspended':
      return draw(await listSuspended(db, page), SuspendedEntry);
    case 'history': {
      const { items, more } = await listHistory(db, page);
      return { content: items.length === 0 ? undefined : HistoryList(items, messages), more };
    }
  }
}

/** The reports players send, and the moderators' lists and actions (docs/scoreboard.md section 12). */
export function mountModeration(app: Hono<AppEnv>) {
  const limit = bodyLimit({ maxSize: 8192 });
  app.post('/scores/:id/report', limit, async (c) => {
    const id = c.req.param('id');
    return takeReport(c, openDatabase(c.env.DB), 'score', id, scoreHref(id));
  });
  app.post('/course-scores/:id/report', limit, async (c) => {
    const id = c.req.param('id');
    return takeReport(c, openDatabase(c.env.DB), 'course-score', id, courseRunHref(id));
  });
  app.post('/players/:handle/report', limit, async (c) => {
    const handle = c.req.param('handle');
    const db = openDatabase(c.env.DB);
    const player = await db.query.profile.findFirst({
      where: eq(profile.handle, handle.toLowerCase()),
      columns: { userId: true },
    });
    return takeReport(c, db, 'player', player?.userId, playerHref(handle));
  });

  // Anyone but a moderator, signed in or not, gets what a path without a route answers, before anything reads the
  // request, so nothing here shows that it exists (as the Registry's `/admin`).
  app.use(`${ADMIN_PATH}/*`, async (c, next) => {
    if (!c.get('viewer')?.moderator) {
      return ['GET', 'HEAD'].includes(c.req.method) ? notFound(c, 'page') : c.notFound();
    }
    await next();
  });

  app.get(ADMIN_PATH, async (c) => {
    c.header('cache-control', 'private, no-store');
    const view = VIEWS.find((value) => value === (c.req.query('view') ?? 'open'));
    const page = Number(c.req.query('page') ?? 1);
    if (view === undefined || !Number.isSafeInteger(page) || page < 1 || page > 100000) return notFound(c, 'page');
    const messages = pageMessages(c);
    const t = messages.moderation;
    const { content, more } = await loadView(openDatabase(c.env.DB), view, page, messages);
    return c.html(
      renderHTML(
        Layout({
          meta: { ...meta(c, t.title, t.title, [{ label: t.title }]), noindex: true },
          children: html`${PageHeader({ title: t.title })}
            <nav class="flex flex-wrap gap-2" aria-label=${t.viewsLabel}>
              ${VIEWS.map(
                (value) =>
                  html`<a
                    class="btn"
                    data-size="sm"
                    data-variant=${value === view ? 'primary' : 'outline'}
                    aria-current=${value === view ? 'page' : nothing}
                    href=${viewHref(value)}
                    >${t.views[value]}</a
                  >`,
              )}
            </nav>
            ${content ?? html`<p>${t.empty}</p>`}
            ${
              page > 1 || more
                ? html`<div class="flex gap-2">
                    ${page > 1 ? html`<a class="btn" data-variant="outline" href=${withQuery(c, 'page', String(page - 1))}>${t.previous}</a>` : nothing}
                    ${more ? html`<a class="btn" data-variant="outline" href=${withQuery(c, 'page', String(page + 1))}>${t.next}</a>` : nothing}
                  </div>`
                : nothing
            }`,
        }),
      ),
    );
  });

  for (const kind of Object.keys(MODERATION_PATHS) as ModerationSubject[]) {
    app.post(`${ADMIN_PATH}/${MODERATION_PATHS[kind]}/:id`, limit, async (c) => {
      if (!validOrigin(c)) return c.body(null, 403);
      const { action, reporter, note: typed, from } = await c.req.parseBody();
      const id = c.req.param('id')!;
      const note = typeof typed === 'string' ? typed.trim() : '';
      const act = findAction(kind, action, reporter);
      if (act === undefined) return c.body(null, 400);
      const db = openDatabase(c.env.DB);
      if (
        note.length > MAX_REASON_LENGTH ||
        (note === '' && REASONED.has(action as string) && !(await hasOpenReport(db, kind, id)))
      ) {
        return c.text(pageMessages(c).moderation.noteRequired, 400);
      }
      await act(db, id, { moderatorId: c.get('viewer')!.userId, note, now: Date.now() });
      if (from === 'page') {
        if (kind !== 'player') return c.redirect(kind === 'score' ? scoreHref(id) : courseRunHref(id), 303);
        const player = await db.query.profile.findFirst({ where: eq(profile.userId, id), columns: { handle: true } });
        if (player !== undefined) return c.redirect(playerHref(player.handle), 303);
      }
      return c.redirect(viewHref(LIST_OF[action as string] ?? 'open'), 303);
    });
  }
}
