import { Hono } from 'hono';
import { describeRoute, openAPIRouteHandler, resolver, validator } from 'hono-openapi';
import { parseReplay, ReplayParseError, serializeReplay } from '@be-music/player-engine/replay';
import * as v from 'valibot';
import { loadAccount } from '../accounts.ts';
import { tellOvertaken } from '../notifications.ts';
import { AVATAR_MAX_BYTES, putAvatar, removeAvatar } from '../avatars.ts';
import { CARD_HEIGHT, CARD_MAX_BYTES, CARD_WIDTH, cardURL, putScoreCard } from '../cards.ts';
import { updateProfile } from '../profiles.ts';
import type { AppEnv } from '../app.ts';
import { loadSession, passOnSetCookies } from '../auth.ts';
import { openDatabase } from '../db/client.ts';
import { readJSONBody, SUBMISSION_LIMITS } from '../http/body.ts';
import { loadMyRank, loadRanking, type RankingFilter } from '../ranking.ts';
import { refreshChartsetIfUnchecked, type ChartsetLookup } from '../chartsets/refresh.ts';
import { isOn } from '../http/query.ts';
import { submittingUserAgent } from '../http/user-agent.ts';
import { afterResponse } from '../http/after-response.ts';
import { loadReplayAccess, loadScoreDetail, toScoreResponse } from '../scores/detail.ts';
import { confirmByRegistry } from '../scores/chart-files.ts';
import { submitScore } from '../scores/submit.ts';
import { replayResponse } from './replay-response.ts';
import { mountCourseRoutes } from './v0-courses.ts';
import { mountLibraryRoutes } from '../library.ts';
import { mountChartRoutes } from './v0-charts.ts';
import { mountRivalRoutes } from './v0-rivals.ts';
import { mountTableRoutes } from './v0-tables.ts';
import { mountEventRoutes } from './v0-events.ts';
import { callerOf, isModeratorAccount } from '../moderation/moderators.ts';
import { canSeeScore, setScoreHidden } from '../scores/visibility.ts';
import { dashboardCORS, loadPlayerSummary } from '../summary.ts';
import {
  accountResponse,
  errorResponse,
  myRankQuery,
  myRankResponse,
  playerSummaryResponse,
  profileUpdateBody,
  rankingQuery,
  rankingResponse,
  scoreResponse,
  scoreVisibilityBody,
  scoreVisibilityResponse,
  submissionBody,
  submissionResponse,
  type Answer,
} from './schemas.ts';

/** A JSON response of `schema` for the OpenAPI document. */
const json = (description: string, schema: Parameters<typeof resolver>[0]) => ({
  description,
  content: { 'application/json': { schema: resolver(schema) } },
});

/** The answer to a request that needs the player while Accounts cannot confirm them. */
const ACCOUNTS_UNAVAILABLE = { error: 'accounts-unavailable' } as const;

const signInRequired = json('No session: sign in first (anonymously is enough).', errorResponse(['sign-in-required']));
const notFound = (what: string) => json(`${what} does not exist.`, errorResponse(['not-found']));

/** The OpenAPI document's header; the paths come from the routes' `describeRoute` and validators. */
export const OPENAPI_DOCUMENTATION = {
  openapi: '3.1.0',
  info: {
    title: 'Be-Music Scoreboard API',
    version: '0',
    description:
      'Version 0 is a Public Beta: it may still change incompatibly (docs/scoreboard.md section 8), ' +
      'and unavoidable circumstances may require us to delete data. Requests are authenticated with a host-only OIDC ' +
      'app session or a resource-bound Accounts access token; reads are public. While Accounts cannot confirm a ' +
      'session or token, public reads answer as they do signed out, and what needs a session answers 503 ' +
      '`accounts-unavailable` instead of 401.',
  },
  servers: [{ url: '/api/v0' }],
};

/**
 * Version 0 of the Scoreboard API, mounted at `/api/v0` (docs/scoreboard.md section 8). Version 0 is a Public Beta:
 * it may still change incompatibly, and unavoidable circumstances may require us to delete data. Once stable it becomes `/api/v1`, and
 * breaking changes after that go into a new version mounted next to the old one.
 */
export function createV0API(options: { now: () => number; newId: () => string; chartsetLookup: ChartsetLookup }) {
  const { now, newId, chartsetLookup } = options;
  const v0 = new Hono<AppEnv>();

  v0.use('*', async (c, next) => {
    c.set('db', openDatabase(c.env.DB));
    // Signed-out reads (most of the API's traffic) carry no session cookie and skip the session lookup altogether.
    const { session, setCookies, accountsUnavailable } = await loadSession(c.env, c.req.raw);
    c.set('userId', session?.user.id);
    c.set('account', session !== null && 'account' in session ? session.account : undefined);
    await next();
    // To the routes nobody is signed in, so each one that needs the player refused with a 401. The sign-in may be fine:
    // say that it could not be checked, so that no client signs the player in again or takes them for signed out.
    if (accountsUnavailable && c.res.status === 401) c.res = Response.json(ACCOUNTS_UNAVAILABLE, { status: 503 });
    passOnSetCookies(c.res, setCookies);
  });

  v0.get(
    '/openapi.json',
    openAPIRouteHandler(v0, { documentation: OPENAPI_DOCUMENTATION, exclude: ['/openapi.json'] }),
  );

  mountAccountRoutes(v0, { now });
  mountScoreSubmissionRoute(v0, { now, newId, chartsetLookup });
  mountScoreRoutes(v0, { now });
  mountChartRankingRoutes(v0);
  mountCourseRoutes(v0, { now, newId });
  mountLibraryRoutes(v0);
  mountRivalRoutes(v0, { now });
  mountChartRoutes(v0);
  mountTableRoutes(v0);
  mountEventRoutes(v0, { now, newId });

  return v0;
}

/** Mounts the signed-in account's routes: the account, its totals, its handle and display name, and its icon. */
function mountAccountRoutes(v0: Hono<AppEnv>, options: { now: () => number }): void {
  const { now } = options;

  v0.get(
    '/me',
    describeRoute({
      tags: ['Account'],
      summary: 'My account',
      responses: {
        200: json('The signed-in account.', accountResponse),
        401: signInRequired,
        404: notFound('The account'),
      },
    }),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      const account = await loadAccount(c.get('db'), userId);
      if (account === undefined) return c.json({ error: 'not-found' }, 404);
      return c.json(account satisfies Answer<typeof accountResponse>);
    },
  );

  // Read by the Dashboard's page from the browser, as the Registry's summary is (ADR 0047): a 401 carries the CORS
  // headers too, so the page can tell a signed-out Scoreboard from one that does not answer.
  v0.get(
    '/me/summary',
    describeRoute({
      tags: ['Account'],
      summary: 'My totals',
      description:
        'Totals for the signed-in Accounts account, for the Dashboard. Answers the Accounts issuer’s origin with CORS and credentials.',
      responses: {
        200: json('My totals.', playerSummaryResponse),
        401: signInRequired,
        404: notFound('The account'),
      },
    }),
    async (c) => {
      const headers = {
        ...dashboardCORS(c.req.header('origin'), c.env.AUTH_ISSUER),
        'cache-control': 'private, no-store',
      };
      const userId = c.get('userId');
      const account = c.get('account');
      if (userId === undefined || account === undefined) return c.json({ error: 'sign-in-required' }, 401, headers);
      const summary = await loadPlayerSummary(c.get('db'), { userId, accountId: account.sub, now: now() });
      if (summary === undefined) return c.json({ error: 'not-found' }, 404, headers);
      return c.json(summary satisfies Answer<typeof playerSummaryResponse>, 200, headers);
    },
  );

  v0.patch(
    '/me',
    describeRoute({
      tags: ['Account'],
      summary: 'Change my handle or display name',
      description:
        'Fields left out stay as they are. The old handle stays reserved for the player, and its pages redirect to the new one.',
      responses: {
        200: json('The account after the change.', accountResponse),
        400: json(
          'The handle or the display name breaks a rule (`detail`: format, reserved, empty, length, characters).',
          errorResponse(['invalid-handle', 'invalid-display-name']),
        ),
        401: signInRequired,
        404: notFound('The account'),
        409: json('Another player holds this handle, now or formerly.', errorResponse(['handle-taken'])),
      },
      requestBody: { required: true, content: { 'application/json': { schema: resolver(profileUpdateBody) } } },
    }),
    validator('json', profileUpdateBody),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      if (c.env.AUTH_ISSUER)
        return c.json({ error: 'managed-by-accounts', manageURL: new URL('/account', c.env.AUTH_ISSUER).href }, 409);
      const result = await updateProfile(c.get('db'), userId, c.req.valid('json'));
      if (!result.ok) {
        return result.status === 400
          ? c.json({ error: result.error, detail: result.detail }, 400)
          : c.json({ error: result.error }, result.status);
      }
      const account = await loadAccount(c.get('db'), userId);
      if (account === undefined) return c.json({ error: 'not-found' }, 404);
      return c.json(account satisfies Answer<typeof accountResponse>);
    },
  );

  v0.put(
    '/me/avatar',
    describeRoute({
      tags: ['Account'],
      summary: 'Upload my icon',
      description: `The image itself as the body: WebP, PNG or JPEG (recognized by its signature), at most ${AVATAR_MAX_BYTES / 1024} KB. Clients shrink it to a 256 px square first.`,
      requestBody: {
        required: true,
        content: {
          'image/webp': { schema: { type: 'string', format: 'binary' } },
          'image/png': { schema: { type: 'string', format: 'binary' } },
          'image/jpeg': { schema: { type: 'string', format: 'binary' } },
        },
      },
      responses: {
        200: json('The account with its new icon.', accountResponse),
        400: json('No image was sent.', errorResponse(['empty-body'])),
        401: signInRequired,
        413: json('The image is too large.', errorResponse(['avatar-too-large'])),
        415: json('Not a WebP, PNG or JPEG image.', errorResponse(['unsupported-image'])),
      },
    }),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      if (c.env.AUTH_ISSUER)
        return c.json({ error: 'managed-by-accounts', manageURL: new URL('/account', c.env.AUTH_ISSUER).href }, 409);
      const declared = Number(c.req.header('content-length') ?? '0');
      if (declared > AVATAR_MAX_BYTES) return c.json({ error: 'avatar-too-large' }, 413);
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      const result = await putAvatar(c.get('db'), c.env.BLOBS, userId, bytes);
      if (!result.ok) return c.json({ error: result.error }, result.status);
      const account = await loadAccount(c.get('db'), userId);
      if (account === undefined) return c.json({ error: 'not-found' }, 404);
      return c.json(account satisfies Answer<typeof accountResponse>);
    },
  );

  v0.delete(
    '/me/avatar',
    describeRoute({
      tags: ['Account'],
      summary: 'Remove my icon',
      description: 'Goes back to the icon generated from the account.',
      responses: { 200: json('The account with the generated icon.', accountResponse), 401: signInRequired },
    }),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      if (c.env.AUTH_ISSUER)
        return c.json({ error: 'managed-by-accounts', manageURL: new URL('/account', c.env.AUTH_ISSUER).href }, 409);
      await removeAvatar(c.get('db'), c.env.BLOBS, userId);
      const account = await loadAccount(c.get('db'), userId);
      if (account === undefined) return c.json({ error: 'not-found' }, 404);
      return c.json(account satisfies Answer<typeof accountResponse>);
    },
  );
}

/** Mounts `POST /scores`, which takes a play's replay and its fingerprint documents. */
function mountScoreSubmissionRoute(
  v0: Hono<AppEnv>,
  options: { now: () => number; newId: () => string; chartsetLookup: ChartsetLookup },
): void {
  const { now, newId, chartsetLookup } = options;

  v0.post(
    '/scores',
    describeRoute({
      tags: ['Scores'],
      summary: 'Submit a play',
      description:
        'Submits a replay with its fingerprint documents. The body is JSON, gzip-compressed (`Content-Encoding: ' +
        'gzip`). The server re-simulates the play under every ruleset and answers its figures and ranks. The same ' +
        'play submitted again by the same account answers 200 with the stored result. A play at another tempo, or a ' +
        'course stage sent on its own, is stored without ranking it (`unranked`): the Scoreboard decides what it ' +
        'shows.',
      requestBody: {
        required: true,
        content: { 'application/json': { schema: resolver(submissionBody) } },
      },
      responses: {
        201: json('Accepted.', submissionResponse),
        200: json('Already submitted by this account: the stored result.', submissionResponse),
        400: json(
          'The body is not a submission.',
          errorResponse(['invalid-submission', 'empty-body', 'invalid-encoding', 'invalid-json']),
        ),
        401: signInRequired,
        409: json(
          '`chart-document-required`: send `chartDocument` too. `play-already-submitted`: another account sent it.',
          errorResponse(['chart-document-required', 'play-already-submitted']),
        ),
        413: json('The body is too large.', errorResponse(['body-too-large'])),
        415: json('Not gzip-compressed JSON.', errorResponse(['expected-json', 'unsupported-encoding'])),
        403: json('A moderator has suspended the player.', errorResponse(['account-suspended'])),
        422: json(
          'The play cannot be stored: an auto play, a malformed replay, a replay without fingerprints, a ' +
            'fingerprint document that does not hash to the replay’s fingerprint, a play document that is no ' +
            'outcome of the chart’s `#RANDOM` branches, a replay whose chart gameplay ' +
            'options are not the ones its chart runs, or a replay whose notes, judge rank or TOTAL are not the ' +
            'ones its play document describes.',
          errorResponse([
            'invalid-replay',
            'auto-play',
            'two-player',
            'missing-fingerprint',
            'play-document-not-a-document',
            'play-document-fingerprint-mismatch',
            'chart-document-not-a-document',
            'chart-document-fingerprint-mismatch',
            'play-not-a-chart-outcome',
            'chart-play-options-mismatch',
            'replay-chart-mismatch',
          ]),
        ),
        429: json('Too many submissions; retry after `Retry-After` seconds.', errorResponse(['rate-limited'])),
      },
    }),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) {
        return c.json({ error: 'sign-in-required' }, 401);
      }
      if (c.env.SUBMIT_LIMITER !== undefined) {
        const { success } = await c.env.SUBMIT_LIMITER.limit({ key: userId });
        if (!success) return c.json({ error: 'rate-limited' }, 429, { 'Retry-After': '60' });
      }
      const body = await readJSONBody(c.req.raw, SUBMISSION_LIMITS);
      if (!body.ok) {
        return c.json({ error: body.reason }, body.status);
      }
      const parsedBody = v.safeParse(submissionBody, body.value);
      if (!parsedBody.success) {
        return c.json({ error: 'invalid-submission' }, 400);
      }
      let replay;
      try {
        replay = parseReplay(parsedBody.output.replay);
      } catch (error) {
        if (error instanceof ReplayParseError) return c.json({ error: 'invalid-replay', detail: error.message }, 422);
        throw error;
      }
      const outcome = await submitScore(
        { db: c.get('db'), blobs: c.env.BLOBS, now, newId },
        {
          userId,
          replay,
          replayText: serializeReplay(replay),
          playDocument: parsedBody.output.playDocument,
          chartDocument: parsedBody.output.chartDocument,
          submittedBy: c.req.header('be-music-client'),
          userAgent: submittingUserAgent(c.req.raw.headers),
        },
      );
      if (outcome.status === 'rejected') {
        return c.json(
          { error: outcome.reason, ...(outcome.detail !== undefined ? { detail: outcome.detail } : {}) },
          outcome.httpStatus,
        );
      }
      const { status, ...rest } = outcome;
      if (status === 'accepted') await tellOvertaken(c.env.DB, rest.scoreId, now());
      // After the response, without holding it up: the Registry says whether it knows the chart's file, and a chart seen
      // for the first time is filed under its chartset.
      if (status === 'accepted') {
        afterResponse(c, async () => {
          await confirmByRegistry(c.get('db'), c.env, now(), { chartFingerprint: rest.chartFingerprint });
          await refreshChartsetIfUnchecked(c.get('db'), chartsetLookup, rest.chartFingerprint, now());
        });
      }
      return c.json(rest satisfies Answer<typeof submissionResponse>, status === 'accepted' ? 201 : 200);
    },
  );
}

/** Mounts the routes of one stored play: reading it, hiding it, its share card and its replay. */
function mountScoreRoutes(v0: Hono<AppEnv>, options: { now: () => number }): void {
  const { now } = options;

  v0.get(
    '/scores/:id',
    describeRoute({
      tags: ['Scores'],
      summary: 'A play',
      description: 'A hidden play answers only its player; to anyone else it does not exist.',
      responses: { 200: json('The play under every ruleset.', scoreResponse), 404: notFound('The score') },
    }),
    async (c) => {
      const detail = await loadScoreDetail(c.get('db'), c.req.param('id'));
      if (detail === undefined || !canSeeScore(detail.score, c.get('userId'))) {
        return c.json({ error: 'not-found' }, 404);
      }
      return c.json(toScoreResponse(detail) satisfies Answer<typeof scoreResponse>);
    },
  );

  v0.patch(
    '/scores/:id',
    describeRoute({
      tags: ['Scores'],
      summary: 'Hide or show my play',
      description:
        'A hidden play is kept, but leaves the rankings, the personal bests, the figures and every list, and only its player can open it. The player’s bests on the chart are rebuilt from the plays still shown.',
      responses: {
        200: json('The play’s visibility after the change.', scoreVisibilityResponse),
        401: signInRequired,
        403: json(
          'Someone else played it, or moderation hides it: a moderator holds it or has suspended the player.',
          errorResponse(['not-your-score', 'score-moderated']),
        ),
        404: notFound('The score'),
      },
    }),
    validator('json', scoreVisibilityBody),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      const id = c.req.param('id');
      const result = await setScoreHidden(c.get('db'), id, userId, c.req.valid('json').hidden, now());
      if (!result.ok) return c.json({ error: result.error }, result.status);
      return c.json({ id, hidden: result.hidden } satisfies Answer<typeof scoreVisibilityResponse>);
    },
  );

  v0.put(
    '/scores/:id/card',
    describeRoute({
      tags: ['Scores'],
      summary: 'Upload a play’s share card',
      description: `The ${CARD_WIDTH} x ${CARD_HEIGHT} picture link previews of the score page show (og:image), drawn by the player’s browser: PNG, WebP or JPEG, at most ${CARD_MAX_BYTES / 1024} KB. Only the play’s player can upload it.`,
      requestBody: {
        required: true,
        content: {
          'image/png': { schema: { type: 'string', format: 'binary' } },
          'image/webp': { schema: { type: 'string', format: 'binary' } },
          'image/jpeg': { schema: { type: 'string', format: 'binary' } },
        },
      },
      responses: {
        200: json('Stored.', v.object({ cardUrl: v.string() })),
        400: json('No image was sent.', errorResponse(['empty-body'])),
        401: signInRequired,
        403: json('Someone else played it.', errorResponse(['not-your-score'])),
        404: notFound('The score'),
        413: json('The image is too large.', errorResponse(['card-too-large'])),
        415: json('Not a PNG, WebP or JPEG image.', errorResponse(['unsupported-image'])),
      },
    }),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      if (Number(c.req.header('content-length') ?? '0') > CARD_MAX_BYTES)
        return c.json({ error: 'card-too-large' }, 413);
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      const result = await putScoreCard(c.get('db'), c.env.BLOBS, c.req.param('id'), userId, bytes);
      if (!result.ok) return c.json({ error: result.error }, result.status);
      return c.json({ cardUrl: cardURL(c.req.param('id'), result.cardKey) });
    },
  );

  v0.get(
    '/scores/:id/replay',
    describeRoute({
      tags: ['Scores'],
      summary: 'A play’s replay',
      description: 'The stored replay, gzip-compressed. Only its player can read a private one.',
      responses: {
        200: { description: 'The replay (docs/replay.md).', content: { 'application/json': {} } },
        404: notFound('The score or its replay'),
      },
    }),
    async (c) => {
      const moderator = await isModeratorAccount(c.env, c.get('db'), callerOf(c));
      return replayResponse(c, await loadReplayAccess(c.get('db'), c.req.param('id'), c.get('userId'), moderator));
    },
  );
}

/** Mounts a chart's ranking and my rank on it. */
function mountChartRankingRoutes(v0: Hono<AppEnv>): void {
  v0.get(
    '/charts/:chartFingerprint/scoreboard',
    describeRoute({
      tags: ['Rankings'],
      summary: 'A chart’s ranking',
      description:
        'Players by best EX-Score under one ruleset; ties share a rank. With `rivals`, only my rivals, guests among them included. A chart not listed yet has nobody but me on it, or my rivals once I have a record on it.',
      responses: {
        200: json('A page of the ranking.', rankingResponse),
        401: json('`rivals` was asked for without a session.', errorResponse(['sign-in-required'])),
      },
    }),
    validator('query', rankingQuery),
    async (c) => {
      const query = c.req.valid('query');
      const rivals = isOn(query.rivals);
      const userId = c.get('userId');
      if (rivals) c.header('cache-control', 'private, no-store');
      if (rivals && userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      const filter: RankingFilter = {
        chartFingerprint: c.req.param('chartFingerprint'),
        ruleset: query.ruleset,
        assisted: isOn(query.assisted),
        // A rival is someone the player picked, guest or not.
        includeAnonymous: rivals || isOn(query.anonymous),
        playedHereOnly: isOn(query.played),
        viewerId: userId,
        ...(rivals && userId !== undefined ? { rivalsOf: userId } : {}),
      };
      const ranking = await loadRanking(c.get('db'), filter, { offset: query.offset, limit: query.limit });
      return c.json({ ...ranking, offset: query.offset, limit: query.limit } satisfies Answer<typeof rankingResponse>);
    },
  );

  v0.get(
    '/charts/:chartFingerprint/scoreboard/me',
    describeRoute({
      tags: ['Rankings'],
      summary: 'My rank on a chart',
      description:
        'My best on the chart and my rank among every player, anonymous ones included; alone on a chart not listed yet.',
      responses: {
        200: json('My rank.', myRankResponse),
        401: signInRequired,
        404: json('I have not played the chart under these filters.', errorResponse(['not-played'])),
      },
    }),
    validator('query', myRankQuery),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      const query = c.req.valid('query');
      const mine = await loadMyRank(c.get('db'), {
        userId,
        chartFingerprint: c.req.param('chartFingerprint'),
        ruleset: query.ruleset,
        assisted: isOn(query.assisted),
      });
      if (mine === undefined) return c.json({ error: 'not-played' }, 404);
      return c.json(mine satisfies Answer<typeof myRankResponse>);
    },
  );
}
