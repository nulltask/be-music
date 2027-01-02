import type { Hono } from 'hono';
import { deliverOutbox } from '../api/v0-releases.ts';
import { artistAvatarURL } from '../browse/browse.ts';
import type { Actor, AppContext, AppEnv } from '../context.ts';
import { TRANSFER_KINDS, type TransferKind } from '../db/schema.ts';
import { Problem } from '../http/problem.ts';
import { TRANSFERS_PATH } from '../notifications/notices.ts';
import { searchArtists } from '../publishers/artists.ts';
import { teamAvatarURL } from '../publishers/team-avatars.ts';
import { searchTeams } from '../publishers/teams.ts';
import {
  decideTransfers,
  findRecipient,
  MAX_BULK_TRANSFERS,
  offerTransfers,
  pendingTransfers,
  tracksOfReleases,
  transferCandidates,
  type TransferDecision,
} from '../transfers/transfers.ts';
import { authorOrSignIn, frameFor, page, seeOther, text, UUID } from './page-kit.ts';
import {
  NEW_TRANSFER_PATH,
  newTransferBody,
  outcomePath,
  recipientId,
  TRANSFER_DECISIONS_PATH,
  transfersBody,
  type RecipientError,
  type TransferOutcome,
} from './transfer-pages.ts';
import { transferText } from './transfer-text.ts';

type Work = { kind: TransferKind; id: string };

const DECISIONS: readonly TransferDecision[] = ['accept', 'decline', 'cancel'];
const SUGGESTIONS = 5;

const idsOf = (values: readonly unknown[]): string[] => [
  ...new Set(values.filter((id): id is string => typeof id === 'string' && UUID.test(id))),
];

/** Refuses a selection that is empty or more than one request takes. */
function checkCount(count: number): void {
  if (count === 0) throw new Problem(422, 'invalid-body', 'Select at least one item.');
  if (count > MAX_BULK_TRANSFERS)
    throw new Problem(422, 'invalid-body', `Choose at most ${MAX_BULK_TRANSFERS} items at a time.`);
}

/** What the form before this page did, as `outcomePath` put it in the address. */
function outcomeOf(c: AppContext): TransferOutcome | undefined {
  const action = ([...DECISIONS, 'offer'] as const).find((choice) => choice === c.req.query('did'));
  const [done, failed] = [Number(c.req.query('done')), Number(c.req.query('failed'))];
  if (action === undefined || ![done, failed].every((value) => Number.isSafeInteger(value) && value >= 0))
    return undefined;
  return { action, done, failed };
}

async function newTransferPage(
  c: AppContext,
  actor: Actor,
  works: readonly Work[],
  refused?: { recipient: string; error: RecipientError },
): Promise<Response> {
  // A refused form answers at the list's path, whose links (the language, the switcher) must lead back to the form.
  const query = new URLSearchParams(works.map(({ kind, id }) => [kind, id]));
  const requestURL = refused === undefined ? c.req.url : new URL(`${NEW_TRANSFER_PATH}?${query}`, c.req.url).href;
  const frame = await frameFor(c, actor, { requestURL });
  const body = newTransferBody(frame.locale, {
    issuer: c.env.AUTH_ISSUER,
    works: await transferCandidates(c, actor, works),
    ...refused,
  });
  return page(c, frame, transferText(frame.locale).offerHeading, body, refused === undefined ? 200 : 422);
}

/** Handing tracks and Packages over, and answering such offers one by one or together (section 3.9). */
export function mountTransferPages(pages: Hono<AppEnv>): void {
  pages.get(TRANSFERS_PATH, async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const frame = await frameFor(c, author.actor);
    const [incoming, outgoing] = await Promise.all([
      pendingTransfers(c, author.actor, 'incoming'),
      pendingTransfers(c, author.actor, 'outgoing'),
    ]);
    const body = transfersBody(frame.locale, {
      issuer: c.env.AUTH_ISSUER,
      incoming,
      outgoing,
      outcome: outcomeOf(c),
    });
    return page(c, frame, transferText(frame.locale).heading, body);
  });

  pages.get(NEW_TRANSFER_PATH, async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const tracks = [
      ...idsOf(c.req.queries('track') ?? []),
      // The track list selects Releases, as its other form does.
      ...(await tracksOfReleases(c, idsOf(c.req.queries('release') ?? []))),
    ];
    const works: Work[] = [
      ...[...new Set(tracks)].map((id) => ({ kind: 'track', id }) as const),
      ...idsOf(c.req.queries('package') ?? []).map((id) => ({ kind: 'package', id }) as const),
    ];
    if (works.length > 0) checkCount(works.length);
    return newTransferPage(c, author.actor, works);
  });

  pages.get(`${TRANSFERS_PATH}/recipient-suggestions`, async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const q = c.req.query('q')?.trim().replace(/^@/, '').slice(0, 64);
    c.header('cache-control', 'private, no-store');
    if (!q) return c.json({ items: [] });
    const [artists, teams] = await Promise.all([
      searchArtists(c, { q }, SUGGESTIONS),
      searchTeams(c, { q }, SUGGESTIONS),
    ]);
    return c.json({
      items: [
        ...artists.items.map((artist) => ({
          id: recipientId({ kind: 'artist', slug: artist.slug }),
          label: `${artist.displayName} · @${artist.slug}`,
          avatarURL: artistAvatarURL(c.env.AUTH_ISSUER, artist.slug),
        })),
        ...teams.items.map((team) => ({
          id: recipientId({ kind: 'team', slug: team.slug }),
          // A Team without a slug of its own has its ID there, which tells a reader nothing.
          label: team.slug === team.id ? team.displayName : `${team.displayName} · @${team.slug}`,
          avatarURL: teamAvatarURL(team.slug),
        })),
      ],
    });
  });

  pages.post(TRANSFERS_PATH, async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const form = await c.req.formData();
    const named = new Map<string, Work>();
    for (const value of form.getAll('work')) {
      if (typeof value !== 'string') continue;
      const [kind, id] = value.split(':');
      const known = TRANSFER_KINDS.find((choice) => choice === kind);
      if (known !== undefined && id !== undefined && UUID.test(id)) named.set(`${kind}:${id}`, { kind: known, id });
    }
    const works = [...named.values()];
    checkCount(works.length);
    const name = text(form, 'recipient') ?? '';
    const refuse = (error: RecipientError) => newTransferPage(c, author.actor, works, { recipient: name, error });
    const recipient = await findRecipient(c, name);
    if (recipient === undefined) return refuse('unknown');
    const candidates = await transferCandidates(c, author.actor, works);
    if (candidates.some((work) => work.publisher.id === recipient.id)) return refuse('own');
    const { failed } = await offerTransfers(c, author.actor, works, recipient);
    return seeOther(c, outcomePath({ action: 'offer', done: works.length - failed.length, failed: failed.length }));
  });

  pages.post(TRANSFER_DECISIONS_PATH, async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const form = await c.req.formData();
    const decision = DECISIONS.find((choice) => choice === text(form, 'decision'));
    if (decision === undefined) throw new Problem(422, 'invalid-body', 'Choose what to do with the transfers.');
    const ids = idsOf(form.getAll('transfer'));
    checkCount(ids.length);
    const { failed } = await decideTransfers(c, author.actor, ids, decision);
    deliverOutbox(c);
    return seeOther(c, outcomePath({ action: decision, done: ids.length - failed.length, failed: failed.length }));
  });
}
