import type { MiddlewareHandler } from 'hono';
import { countUnread, SERVICE_WORKER_PATH } from '@be-music/service-notifications';
import { loadAccount, type AccountSummary } from '../accounts.ts';
import type { AppEnv } from '../app.ts';
import { loadSession, passOnSetCookies } from '../auth.ts';
import { openDatabase } from '../db/client.ts';
import { accountsUnavailablePage } from './page.ts';

/** Who is looking at a page: their account (and its id, to show them what only they may see), or null when signed out. */
export type Viewer = AccountSummary & {
  userId: string;
  moderator?: boolean;
  /** Notifications not read yet, for the header's bell. */
  unread: number;
};

/** Paths that never show the viewer (assets, icons, the manifest): no session lookup for them. */
function needsViewer(path: string): boolean {
  return (
    path !== SERVICE_WORKER_PATH &&
    !path.startsWith('/assets/') &&
    !path.endsWith('/avatar') &&
    !path.endsWith('/card') &&
    !path.endsWith('.webmanifest')
  );
}

/**
 * Reads the session cookie for the pages, so the header can show the signed-in player. The cookie is the one the
 * player and the API share (same origin); pages are private and revalidated, so showing it is safe. While Accounts cannot
 * confirm the session, the page is shown as it is to anyone signed out, and nothing a page posts is taken.
 */
export const loadViewer: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set('viewer', null);
  let setCookies: string[] = [];
  if (needsViewer(c.req.path)) {
    const loaded = await loadSession(c.env, c.req.raw);
    setCookies = loaded.setCookies;
    c.set('accountsUnavailable', loaded.accountsUnavailable);
    if (loaded.accountsUnavailable && !['GET', 'HEAD'].includes(c.req.method)) return accountsUnavailablePage(c);
    if (loaded.session !== null) {
      const userId = loaded.session.user.id;
      const [account, unread] = await Promise.all([
        loadAccount(openDatabase(c.env.DB), userId),
        countUnread(c.env.DB, userId),
      ]);
      const subject = 'account' in loaded.session ? loaded.session.account.sub : loaded.session.user.id;
      const moderator =
        !!subject &&
        account?.anonymous === false &&
        c.env.MODERATOR_SUBS?.split(',').some((value) => value.trim() === subject) === true;
      c.set('viewer', account === undefined ? null : { ...account, userId, moderator, unread });
    }
  }
  await next();
  passOnSetCookies(c.res, setCookies);
};
