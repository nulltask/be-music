import { ArrowLeft } from 'lucide-static';
import { Icon } from './components/icon.ts';
import type { PageContent } from './template.ts';
import { html, renderHTML } from '@be-music/service-web-theme/server';
import { configuredServiceOrigins } from '@be-music/service-web-theme';
/** What every Scoreboard page shares: its meta, the viewer's display ruleset, query links, small value formatters. */
import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';
import type { AppEnv } from '../app.ts';
import { chartsetHref, LocalTime } from './components/basics.ts';
import { Layout, type Crumb, type PageMeta } from './layout.ts';
import { RULESET_COOKIE, resolveDisplayRuleset } from './preferences.ts';
import { LOCALE_COOKIE, messagesFor, resolveLocale, type Locale, type Messages } from './i18n/index.ts';

/** A page handler's context; `Path` types its route parameters. */
export type PageContext<Path extends string = string> = Context<AppEnv, Path>;

export function validOrigin(c: PageContext) {
  return c.req.header('origin') === new URL(c.env.PUBLIC_ORIGIN ?? c.req.url).origin;
}

/** Rows per list page. */
export const RECENT_LIMIT = 50;
export const RANKING_LIMIT = 100;

/**
 * Pages change with every submission and follow the viewer's display ruleset (a cookie), so they are private and the
 * browser revalidates every time: a player sees their new score at once.
 */
export const PAGE_CACHE = 'private, max-age=0';

/** The display ruleset lasts a year; switching it again replaces it. The language does too. */
export const RULESET_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** `Artist · ` before the rest of a subtitle, or nothing when the replay carried no artist. */
export const withArtist = (artist: string | null): string =>
  artist !== null && artist.trim().length > 0 ? `${artist} · ` : '';

/** A day for a figure tile (the full time on hover), or `-` when there is none. */
export const day = (epochMs: number | null): PageContent =>
  epochMs === null ? '-' : LocalTime({ at: epochMs, precision: 'day' });

/** A timestamp, or `-` when there is none. */
export const when = (epochMs: number | null): PageContent => (epochMs === null ? '-' : LocalTime({ at: epochMs }));

/** The breadcrumb of a chart's chartset, when it is filed under one. */
export const chartsetCrumbs = (filed: { id: string; title: string } | undefined): Crumb[] =>
  filed === undefined ? [] : [{ label: filed.title, href: chartsetHref(filed.id), kind: 'chartset' }];

/** Detail rows without the ones the replay left empty. */
export const known = (rows: Array<[PageContent, PageContent]>): Array<[PageContent, PageContent]> =>
  rows.filter(([, value]) => value !== '-');

/** A text value a replay may have left out. */
export const orDash = (value: string | number | null): string | number =>
  value === null || value === '' ? '-' : value;

/** The current URL with one query parameter set (or removed with `undefined`). */
export function withQuery(c: Context, key: string, value: string | undefined): string {
  const url = new URL(c.req.url);
  if (value === undefined) url.searchParams.delete(key);
  else url.searchParams.set(key, value);
  return `${url.pathname}${url.search}`;
}

/** The language a page is in (`?lang=`, the viewer's pick, the browser's languages, else English). */
export function pageLocale(c: Context): Locale {
  return resolveLocale({
    query: c.req.query('lang'),
    cookie: getCookie(c, LOCALE_COOKIE),
    acceptLanguage: c.req.header('accept-language'),
  });
}

/** The request's catalog, passed explicitly to each localized template. */
export function pageMessages(c: Context): Messages {
  return messagesFor(pageLocale(c));
}

export function meta(c: Context, title: string, description: string, crumbs: Crumb[] = []): PageMeta {
  const url = new URL(c.req.url);
  const env = (c as Context<AppEnv>).env;
  return {
    title,
    description,
    buildInfo: env?.BUILD_TIMESTAMP
      ? { builtAt: env.BUILD_TIMESTAMP, revision: env.BUILD_REVISION ?? 'unknown' }
      : undefined,
    crumbs,
    url: c.req.url,
    path: `${url.pathname}${url.search}`,
    locale: pageLocale(c),
    ruleset: resolveDisplayRuleset(getCookie(c, RULESET_COOKIE)),
    showEvents: env?.SHOW_EVENTS === 'true',
    viewer: (c as Context<AppEnv>).get('viewer') ?? null,
    // Accounts' issuer runs on the Dashboard host.
    services: configuredServiceOrigins({
      dashboard: env?.AUTH_ISSUER,
      play: env?.PLAY_ORIGIN,
      scoreboard: env?.PUBLIC_ORIGIN,
    }),
  };
}

/** The viewer's display ruleset: every page shows its figures under it (docs/scoreboard.md section 10). */
export function displayRuleset(c: Context) {
  return resolveDisplayRuleset(getCookie(c, RULESET_COOKIE));
}

export function notFound(
  c: Context<AppEnv>,
  kind: 'chart' | 'chartset' | 'course' | 'player' | 'score' | 'table' | 'event' | 'page',
) {
  const t = pageMessages(c).notFound;
  return refusal(c, 404, t.titles[kind], kind === 'player' || kind === 'score' ? t[kind] : t.page);
}

/** What a page that needs the player, or a form they send, answers while Accounts cannot confirm who they are. */
export function accountsUnavailablePage(c: Context<AppEnv>) {
  const t = pageMessages(c).accountsUnavailable;
  c.header('cache-control', 'private, no-store');
  return refusal(c, 503, t.title, t.lead);
}

/**
 * A page for the signed-in player alone, as someone signed out gets it: `children` invites them to sign in. While
 * Accounts cannot confirm the viewer it tells them that instead, as they may be signed in already. Every page of the
 * player's own answers a missing viewer through here.
 */
export function signInPage(c: Context<AppEnv>, pageMeta: PageMeta, children: PageContent) {
  if (c.get('accountsUnavailable')) return accountsUnavailablePage(c);
  return c.html(renderHTML(Layout({ meta: pageMeta, children })));
}

/** A page that says why the one asked for is not shown, with a way on. */
function refusal(c: Context<AppEnv>, status: 404 | 503, title: string, description: string) {
  return c.html(
    renderHTML(
      Layout({
        meta: meta(c, title, description),
        children: html`<section class="flex min-h-[45vh] flex-col items-center justify-center py-12 text-center">
          <p class="text-muted-foreground text-sm font-medium tracking-widest">${status}</p>
          <h1 class="mt-3 text-xl font-semibold sm:text-2xl">${title}</h1>
          <p class="text-muted-foreground mt-3 max-w-xl text-sm leading-relaxed text-balance">${description}</p>
          <a class="btn mt-6" href=${c.req.query('lang') ? `/?lang=${pageLocale(c)}` : '/'}
            >${Icon({ svg: ArrowLeft })}${pageMessages(c).notFound.back}</a
          >
        </section>`,
      }),
    ),
    status,
  );
}
