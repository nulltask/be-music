import type { Notice } from '@be-music/service-notifications';
import type { Env } from '../env.ts';
import type { Row } from '../db/rows.ts';
import { moderatorsOf } from '../moderation/moderators.ts';
import type { TeamRole, TransferKind } from '../db/schema.ts';

/** What the Registry tells Accounts of (docs/registry-spec.md section 3.8); `describe.ts` words it. */
export const NOTIFICATION_KINDS = ['registration', 'invitation', 'transfer', 'moderation', 'report'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** How a registration ended, or why it waits for its author. */
export type RegistrationResult = 'published' | 'ready' | 'needs-fix' | 'failed' | 'blocked';

/** Registrations sent together finish one after another, so their push waits for the next ones. */
const REGISTRATION_DELAY_MS = 2 * 60 * 1000;

const draftPath = (draftId: string) => `/drafts/${draftId}`;

/** A registration's result, for the Account that sent it. */
export function registrationNotice(input: {
  draftId: string;
  generation: number;
  /** The track's Distribution, which its revisions share; a track that was never registered has none yet. */
  distributionId: string | null;
  title: string | null;
  recipient: string;
  result: RegistrationResult;
  now: number;
}): Notice {
  const { draftId, generation, distributionId, title, recipient, result, now } = input;
  return {
    kind: 'registration',
    groupKey: `registration:${result}`,
    item: { key: `${draftId}:${generation}`, distributionId, title, result, href: draftPath(draftId) },
    recipients: recipient,
    now,
    delayMs: REGISTRATION_DELAY_MS,
  };
}

/** {@link registrationNotice} for a draft whose title and sender are not at hand, or `undefined` if it is gone. */
export async function registrationNoticeOf(
  DB: D1Database,
  draft: { id: string; generation: number },
  result: RegistrationResult,
  now: number,
): Promise<Notice | undefined> {
  // A registration sent to be published goes on from `ready` by itself, and its author hears of the end.
  const row = await DB.prepare(
    `select distribution_id as distributionId, json_extract(config_json, '$.track.title') as title,
       coalesce(json_extract(config_json, '$.publication.accountSub'), created_by_account_sub) as recipient
     from drafts where id = ?1
       and not (?2 = 'ready' and coalesce(json_extract(config_json, '$.publication.generation') = generation, 0))`,
  )
    .bind(draft.id, result)
    .first<{
      distributionId: string | null;
      title: string | null;
      recipient: Row<'drafts', 'created_by_account_sub'>['created_by_account_sub'];
    }>();
  if (row === null) return undefined;
  return registrationNotice({ draftId: draft.id, generation: draft.generation, ...row, result, now });
}

/** An invitation to a Team, for its invitee. Its link works without the token only for that Account. */
export function invitationNotice(input: {
  id: string;
  team: string;
  role: TeamRole;
  recipient: string;
  now: number;
}): Notice {
  const { id, team, role, recipient, now } = input;
  return {
    kind: 'invitation',
    groupKey: `invitation:${id}`,
    item: { key: id, team, role, href: `/invitations/${id}` },
    recipients: recipient,
    now,
  };
}

/** Where an Account answers the offers to it, and cancels its own. */
export const TRANSFERS_PATH = '/studio/transfers';

/** Works offered or answered together make one notification, which waits a little for the last of them. */
const TRANSFER_DELAY_MS = 60 * 1000;

export type TransferAction = 'offered' | 'accepted' | 'declined';

/** An offer of a Track or a Package, for everyone who may accept it, except whoever made it. */
export function transferOfferNotice(input: {
  id: string;
  kind: TransferKind;
  title: string;
  from: { id: string; displayName: string };
  to: { id: string };
  actor: string;
  now: number;
}): Notice {
  const { id, kind, title, from, to, actor, now } = input;
  return {
    kind: 'transfer',
    groupKey: `transfer:offered:${from.id}:${to.id}`,
    item: { key: id, work: kind, title, action: 'offered', publisher: from.displayName, href: TRANSFERS_PATH },
    recipients: {
      sql: `select account_sub as account_id from artists where publisher_id = ? and account_sub <> ?
        union select account_sub from team_members where team_id = ? and role in ('owner', 'admin') and account_sub <> ?`,
      params: [to.id, actor, to.id, actor],
    },
    now,
    delayMs: TRANSFER_DELAY_MS,
  };
}

/** The answer to an offer, for the Account that made it, unless it answered itself. */
export function transferAnswerNotice(input: {
  id: string;
  kind: TransferKind;
  title: string | null;
  accepted: boolean;
  to: { id: string; displayName: string };
  recipient: string;
  actor: string;
  now: number;
}): Notice {
  const { id, kind, title, accepted, to, recipient, actor, now } = input;
  const action: TransferAction = accepted ? 'accepted' : 'declined';
  return {
    kind: 'transfer',
    groupKey: `transfer:${action}:${to.id}`,
    item: { key: id, work: kind, title, action, publisher: to.displayName, href: TRANSFERS_PATH },
    recipients: { sql: 'select ? as account_id where ? <> ?', params: [recipient, recipient, actor] },
    now,
    delayMs: TRANSFER_DELAY_MS,
  };
}

export type ModerationAction = 'held' | 'restored' | 'taken-down';

/** What moderation did to a Release, for everyone who works for its Publisher. It never says who reported it. */
export async function moderationNoticeOf(
  DB: D1Database,
  release: { id: string; draftId: string },
  action: ModerationAction,
  now: number,
): Promise<Notice | undefined> {
  const row = await DB.prepare(
    `select t.title, d.publisher_id from releases r join distributions d on d.id = r.distribution_id
       join tracks t on t.id = d.track_id where r.id = ?`,
  )
    .bind(release.id)
    .first<Row<'tracks', 'title'> & Row<'distributions', 'publisher_id'>>();
  if (row === null) return undefined;
  return {
    kind: 'moderation',
    groupKey: `moderation:${action}`,
    item: { key: `${release.id}:${now}`, title: row.title, action, href: draftPath(release.draftId) },
    recipients: {
      sql: `select account_sub as account_id from artists where publisher_id = ?
        union select account_sub from team_members where team_id = ?`,
      params: [row.publisher_id, row.publisher_id],
    },
    now,
  };
}

/** A new report, for the moderators. */
export function reportNotice(env: Env, report: { id: string; category: string; title: string }, now: number): Notice {
  return {
    kind: 'report',
    groupKey: 'report',
    item: { key: report.id, title: report.title, category: report.category, href: '/admin' },
    recipients: {
      sql: 'select value as account_id from json_each(?)',
      params: [JSON.stringify([...moderatorsOf(env)])],
    },
    now,
  };
}
