import type { Hono } from 'hono';
import { setCookie } from 'hono/cookie';
import type { DrawLinkCard } from '@be-music/service-link-preview';
import { Scalar } from '@scalar/hono-api-reference';
import type { AppEnv } from '../app.ts';
import { isRuleset } from '../rulesets.ts';
import { isLocale, LOCALE_COOKIE } from './i18n/index.ts';
import { aboutPage } from './about.ts';
import { avatarImage } from './avatar.ts';
import { helpPage } from './help.ts';
import { courseScoreCardImage, scoreCardImage } from './card.ts';
import { mountClientScript } from './client-script.ts';
import { creatorPage } from './creator.ts';
import { chartPage } from './chart.ts';
import { chartsetPage } from './chartset.ts';
import { coursePage } from './course.ts';
import { courseRunPage } from './course-run.ts';
import { mountLinkCards } from './link-cards.ts';
import { mountIcons } from './icons.ts';
import { STYLESHEET_PATH } from './layout.ts';
import { notFound, RULESET_COOKIE_MAX_AGE } from './page.ts';
import { bodyLimit } from 'hono/body-limit';
import { playerPage, savePlayerBio } from './player.ts';
import { RULESET_COOKIE, safeReturnPath } from './preferences.ts';
import { scorePage } from './score.ts';
import { settingsPage } from './settings.ts';
import { rivalsPage } from './rivals.ts';
import { eventPage, eventsPage } from './events.ts';
import { playerTablePage } from './tables.ts';
import { APP_CSS } from './styles.generated.ts';
import { mountNotifications } from './notifications.ts';
import { mountModeration } from './moderation.ts';
import { referencesPage } from './references.ts';
import { READER_PATH, READER_JS } from './reference.generated.ts';
import { topPage } from './top.ts';
import { loadViewer } from './viewer.ts';

/** Server-rendered Scoreboard pages, at the root of the Scoreboard's own host (docs/scoreboard.md section 10). */
export function mountPages(app: Hono<AppEnv>, drawLinkCard?: DrawLinkCard): void {
  // Every page knows who is looking (the header shows the account); assets skip the lookup.
  app.use('/', loadViewer);
  app.use('/*', loadViewer);

  mountModeration(app);
  mountNotifications(app);
  app.get('/references', referencesPage);
  app.get(READER_PATH, (c) =>
    c.body(READER_JS, 200, {
      'content-type': 'text/javascript; charset=utf-8',
      'cache-control': 'public, max-age=31536000, immutable',
      'content-security-policy': "connect-src 'none'",
    }),
  );
  app.get('/', topPage);
  app.get('/scores/:id', scorePage);
  app.get('/scores/:id/card', scoreCardImage);
  mountLinkCards(app, drawLinkCard);
  app.get('/creators/:kind/:id', creatorPage);
  app.get('/charts/:chartFingerprint', chartPage);
  app.get('/courses/:courseFingerprint', coursePage);
  app.get('/course-scores/:id', courseRunPage);
  app.get('/course-scores/:id/card', courseScoreCardImage);
  app.get('/players/:handle', playerPage);
  // URL encoding can expand each UTF-16 code unit to nine bytes.
  app.post('/players/:handle/bio', bodyLimit({ maxSize: 192 * 1024 }), savePlayerBio);
  app.get('/players/:handle/avatar', avatarImage);
  app.get('/players/:handle/tables/:tableId', playerTablePage);
  app.get('/chartsets/:id', chartsetPage);
  app.get('/settings', settingsPage);
  app.get('/rivals', rivalsPage);
  app.get('/events', eventsPage);
  app.get('/events/:id', eventPage);
  app.get('/about', aboutPage);
  app.get('/help', helpPage);

  // Switches the display ruleset and goes back to the page it was switched on. A dedicated URL keeps the setting out of
  // shareable page URLs, so opening someone's link never changes the viewer's setting.
  app.get('/ruleset/:ruleset', (c) => {
    const ruleset = c.req.param('ruleset');
    if (isRuleset(ruleset)) {
      setCookie(c, RULESET_COOKIE, ruleset, {
        path: '/',
        maxAge: RULESET_COOKIE_MAX_AGE,
        sameSite: 'Lax',
        secure: new URL(c.req.url).protocol === 'https:',
      });
    }
    return c.redirect(safeReturnPath(c.req.query('next')), 303);
  });

  // Switches the page language, like the ruleset switch: kept in a cookie, then back to the page it was switched on.
  app.get('/lang/:locale', (c) => {
    const locale = c.req.param('locale');
    if (isLocale(locale)) {
      setCookie(c, LOCALE_COOKIE, locale, {
        path: '/',
        maxAge: RULESET_COOKIE_MAX_AGE,
        sameSite: 'Lax',
        secure: new URL(c.req.url).protocol === 'https:',
      });
    }
    return c.redirect(safeReturnPath(c.req.query('next')), 303);
  });

  // The API reference, rendered by Scalar from the OpenAPI document. Its script is pinned so the page does not change
  // under us.
  app.get(
    '/api-reference',
    Scalar({
      url: '/api/v0/openapi.json',
      pageTitle: 'Be-Music Scoreboard API',
      cdn: 'https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.72.4',
      // A plain reference: no hosted AI agent and no developer toolbar.
      agent: { disabled: true },
      showDeveloperTools: 'never',
    }),
  );

  mountIcons(app);
  mountClientScript(app);

  // The compiled stylesheet. Its name carries a content hash, so browsers and caches may keep it forever.
  app.get(STYLESHEET_PATH, (c) =>
    c.body(APP_CSS, 200, {
      'content-type': 'text/css; charset=utf-8',
      'cache-control': 'public, max-age=31536000, immutable',
    }),
  );

  app.get('/*', (c) => notFound(c, 'page'));
}
