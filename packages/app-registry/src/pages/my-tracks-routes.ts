import type { Hono } from 'hono';
import { deliverOutbox } from '../api/v0-releases.ts';
import type { AppContext, AppEnv } from '../context.ts';
import { RELEASE_VISIBILITIES } from '../db/schema.ts';
import { termsVersionOf } from '../drafts/rights-model.ts';
import { listMyTracks } from '../drafts/tracks.ts';
import { Problem } from '../http/problem.ts';
import { changeReleaseVisibilities } from '../releases/visibility.ts';
import { incomingTransferCount } from '../transfers/transfers.ts';
import { browseText } from './browse-text.ts';
import { STUDIO_TRACKS_PATH } from './layout.ts';
import { listHref } from './list-pagination.ts';
import {
  myTracksBody,
  outcomeHref,
  TAKEN_DOWN_PARAM,
  TRACKS_VISIBILITY_PATH,
  type VisibilityOutcome,
} from './my-tracks-page.ts';
import { authorOrSignIn, frameFor, page, seeOther, text, visibilityOf } from './page-kit.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What the change before this page did, as `TRACKS_VISIBILITY_PATH` put it in the address. */
function outcomeOf(c: AppContext): VisibilityOutcome | undefined {
  const visibility = RELEASE_VISIBILITIES.find((choice) => choice === c.req.query('visibility'));
  const changed = Number(c.req.query('changed'));
  const at = Number(c.req.query('at'));
  if (visibility === undefined || ![changed, at].every((value) => Number.isSafeInteger(value) && value >= 0))
    return undefined;
  return { visibility, changed, at, failed: (c.req.queries('failed') ?? []).filter((id) => UUID.test(id)) };
}

/** The author pages start here: the tracks the Publisher they act as registered, and the form to add one. */
export function mountMyTracksPages(pages: Hono<AppEnv>): void {
  pages.get(STUDIO_TRACKS_PATH, async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const frame = await frameFor(c, author.actor);
    const context = frame.context;
    const cursor = c.req.query('cursor') || undefined;
    const q = c.req.query('q')?.trim().slice(0, 64) || undefined;
    const takenDown = c.req.query(TAKEN_DOWN_PARAM) === '1';
    const [list, incomingTransfers] = await Promise.all([
      listMyTracks(c, author.actor, { publisherId: context?.current.id, cursor, q, takenDown }),
      incomingTransferCount(c, author.actor),
    ]);
    const notice = c.req.query('notice');
    const showArchive = c.env.SHOW_REGISTRATION_ARCHIVE === 'true';
    const archivedId = showArchive ? c.req.query('archived') : undefined;
    const input = {
      issuer: c.env.AUTH_ISSUER,
      context,
      showArchive,
      list,
      incomingTransfers,
      q,
      takenDown,
      cursor: list.paged ? cursor : undefined,
      termsVersion: termsVersionOf(c),
      outcome: outcomeOf(c),
      ...(notice === 'deleted' || (showArchive && notice === 'restored') ? { notice } : {}),
      ...(archivedId !== undefined && UUID.test(archivedId) ? { archivedId } : {}),
    } as const;
    return page(c, frame, browseText(frame.locale).mine.tracks, myTracksBody(frame.locale, input));
  });

  pages.post(TRACKS_VISIBILITY_PATH, async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const form = await c.req.formData();
    const visibility = visibilityOf(form, RELEASE_VISIBILITIES);
    const ids = new Set(form.getAll('release').filter((id): id is string => typeof id === 'string' && UUID.test(id)));
    if (ids.size === 0) throw new Problem(422, 'invalid-body', 'Select at least one track.');
    const { failed } = await changeReleaseVisibilities(c, author.actor, [...ids], visibility);
    deliverOutbox(c);
    const takenDown = text(form, TAKEN_DOWN_PARAM) === '1';
    const list = listHref(
      STUDIO_TRACKS_PATH,
      text(form, 'q'),
      text(form, 'cursor'),
      takenDown ? { [TAKEN_DOWN_PARAM]: '1' } : {},
    );
    const at = c.get('deps').now();
    return seeOther(c, outcomeHref(list, { visibility, changed: ids.size - failed.length, failed, at }));
  });
}
