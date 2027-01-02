import { loggableError } from '@be-music/service-auth-client/error-log';
import { countUnread, NOTIFICATIONS_PATH } from '@be-music/service-notifications';
import { localeFromCookie, resolveLocale, type Locale } from '@be-music/service-web-theme';
import * as v from 'valibot';
import { currentActor, type Actor, type AppContext } from '../context.ts';
import { Problem } from '../http/problem.ts';
import { isModerator } from '../moderation/moderation.ts';
import { ensureArtistWithAvatar } from '../publishers/artists.ts';
import { publisherContextOf, type PublisherContext } from '../publishers/context.ts';
import { CLIENT_JS_HASH } from './client.generated.ts';
import { pageHeaders, renderPage, type PageFrame } from './layout.ts';
import type { PublicPageMeta } from './link-preview.ts';
import { signInBody, signInHeading, type SignInText } from './sign-in-page.ts';
import { TAKE_DOWN_CONFIRMATION } from './take-down.ts';

/** What every page route shares: the locale, the frame, forms and redirects. */

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function localeOf(c: AppContext): Locale {
  return resolveLocale({
    query: c.req.query('lang'),
    cookie: localeFromCookie(c.req.header('cookie') ?? null),
    acceptLanguage: c.req.header('accept-language'),
  });
}

export function idParam(c: AppContext): string {
  const id = c.req.param('id') ?? '';
  if (!UUID.test(id)) throw new Problem(404, 'not-found', 'No such page.');
  return id;
}

/** The client script (client/main.ts), versioned by its content so it can be cached for good. */
export const CLIENT_SCRIPT = `/assets/client.js?v=${CLIENT_JS_HASH}`;

/**
 * The frame of a page for the signed-in Account: its Artist names it in the header, and the client script keeps its
 * forms from posting on an ended session.
 */
export async function frameFor(c: AppContext, actor: Actor | null, extra: Partial<PageFrame> = {}): Promise<PageFrame> {
  let account: PageFrame['account'];
  let context: PublisherContext | undefined;
  let notifications: PageFrame['notifications'];
  if (actor !== null) {
    try {
      const found = actor.anonymous ? undefined : await ensureArtistWithAvatar(c, actor);
      const artist = found?.artist;
      // After `ensureArtist`, so a new Account's Artist is among its Publishers.
      if (!actor.anonymous) {
        const [acting, unread] = await Promise.all([publisherContextOf(c, actor), countUnread(c.env.DB, actor.sub)]);
        context = acting;
        notifications = { href: NOTIFICATIONS_PATH, unread };
      }
      account =
        artist === undefined
          ? // A guest has no Artist: its Accounts profile names it, and an internal ID never does.
            { ...(await c.get('deps').fetchProfile(c.env, actor.sub)), anonymous: true }
          : {
              handle: artist.slug,
              displayName: artist.displayName,
              anonymous: false,
              ...(found?.avatarURL === undefined ? {} : { avatarURL: found.avatarURL }),
            };
    } catch (error) {
      // Accounts did not answer: the page still works, the header just shows no name. Anything else is a fault of ours.
      if (!(error instanceof Problem)) console.error(loggableError(error));
      account = { handle: '', displayName: '', anonymous: actor.anonymous };
    }
  }
  return {
    issuer: c.env.AUTH_ISSUER,
    showCoursesAndTables: c.env.SHOW_COURSES_AND_TABLES === 'true',
    locale: localeOf(c),
    requestURL: c.req.url,
    account,
    moderator: isModerator(c.env, actor),
    ...(context === undefined ? {} : { context }),
    ...(notifications === undefined ? {} : { notifications }),
    buildInfo:
      c.env.BUILD_REVISION === undefined
        ? undefined
        : { revision: c.env.BUILD_REVISION, builtAt: c.env.BUILD_TIMESTAMP ?? '' },
    ...(actor === null ? {} : { clientScript: CLIENT_SCRIPT }),
    ...extra,
  };
}

/** `frame` for a page anyone may open at `path`, with what search engines and link previews read of it. */
export const publicFrame = (c: AppContext, frame: PageFrame, meta: Omit<PublicPageMeta, 'origin'>): PageFrame => ({
  ...frame,
  publicMeta: { origin: c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin, ...meta },
});

/** As `publicFrame`, for a list: its first page is for search engines, a search or a later page is not. */
export const listFrame = (c: AppContext, frame: PageFrame, path: string, description: string): PageFrame =>
  publicFrame(c, frame, {
    path,
    description,
    listed: !c.req.query('q')?.trim() && c.req.query('cursor') === undefined && c.req.query('sort') === undefined,
  });

export const page = (
  c: AppContext,
  frame: PageFrame,
  title: string,
  body: Parameters<typeof renderPage>[2],
  status = 200,
) => c.body(renderPage(frame, title, body), status as 200, pageHeaders(frame.requestURL));

export const seeOther = (c: AppContext, location: string) => c.redirect(location, 303);

/**
 * Where signing in from this request returns to: the page itself, or for a form the page it was sent from. A form's
 * own path answers only a POST, so a sign-in would land on nothing; a page of another site is never a return path.
 * `undefined` for a form whose page is not known.
 */
export function signInReturnPath(c: AppContext): string | undefined {
  const url = new URL(c.req.url);
  if (c.req.method === 'GET' || c.req.method === 'HEAD') return url.pathname + url.search;
  const referer = c.req.header('referer');
  if (referer !== undefined && URL.canParse(referer)) {
    const from = new URL(referer);
    if (from.origin === url.origin) return from.pathname + from.search;
  }
  return undefined;
}

/** A signed-in Account that may author, or the sign-in page, which returns to the page asked for; `text` says why. */
export async function authorOrSignIn(
  c: AppContext,
  text?: (locale: Locale) => SignInText,
): Promise<{ actor: Actor } | { response: Response }> {
  const actor = await currentActor(c);
  if (actor !== null && !actor.anonymous) return { actor };
  const frame = await frameFor(c, actor);
  const guest = actor !== null;
  const said = text?.(frame.locale);
  return {
    response: page(
      c,
      frame,
      signInHeading(frame.locale, guest, said),
      signInBody(frame.locale, guest, signInReturnPath(c) ?? '/', said),
    ),
  };
}

export const text = (form: FormData, name: string): string | undefined => {
  const value = form.get(name);
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
};

/** What `loading` answers, or `undefined` where it says 404. */
export const orNotFound = <T>(loading: Promise<T>): Promise<T | undefined> =>
  loading.catch((error: unknown) => {
    if (error instanceof Problem && error.status === 404) return undefined;
    throw error;
  });

/** A form value as the API would take it, or 400 with the same issues the API reports. */
export function parse<const Schema extends v.GenericSchema>(schema: Schema, value: unknown): v.InferOutput<Schema> {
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

/** Refuses a take-down sent without its confirmation, so a stray request cannot take anything down in one step. */
export function confirmTakeDown(form: FormData): void {
  if (text(form, TAKE_DOWN_CONFIRMATION) !== 'yes') {
    throw new Problem(400, 'invalid-body', 'Confirm the take-down first.', [
      { path: TAKE_DOWN_CONFIRMATION, message: 'Confirm the take-down first.' },
    ]);
  }
}

/** The visibility a form chose, one of `choices`; 422 for anything else. */
export function visibilityOf<V extends string>(form: FormData, choices: readonly V[]): V {
  const visibility = text(form, 'visibility');
  if (visibility === undefined || !(choices as readonly string[]).includes(visibility)) {
    throw new Problem(422, 'invalid-body', 'Choose a visibility.', [
      { path: 'visibility', message: 'Choose a visibility.' },
    ]);
  }
  return visibility as V;
}

export const generationOf = (form: FormData) => {
  const generation = Number(form.get('generation'));
  if (!Number.isSafeInteger(generation) || generation < 1) throw new Problem(400, 'invalid-body', 'No generation.');
  return generation;
};
