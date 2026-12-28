import {
  GENERATED_AVATAR_VERSION,
  generatedAvatarSVG,
  prepareAvatarUpload,
  type AvatarUpload,
} from '@be-music/service-avatar';
import { and, eq } from 'drizzle-orm';
import { auditStatement } from '../audit.ts';
import type { Actor, AppContext } from '../context.ts';
import { publishers, teams } from '../db/schema.ts';
import { Problem, type ProblemCode } from '../http/problem.ts';
import { requireTeamRole, TEAM_PERMISSIONS } from './teams.ts';

export { AVATAR_MAX_BYTES } from '@be-music/service-avatar';

/**
 * A Team's avatar. Accounts serves an Artist's (ADR 0009), but a Team has no Account, so the Registry keeps the one its
 * members upload in `ARTIFACTS`, under `avatars/<team id>/`. Without one, it draws one from the Team's ID the way
 * Accounts draws an Account's, so the picture stays when the slug changes.
 */

/** Where a page shows the avatar of the Team with `slug`; `version` (from {@link teamAvatarVersion}) busts caches. */
export function teamAvatarURL(slug: string, version?: string): string {
  return `/teams/${encodeURIComponent(slug)}/avatar${version === undefined ? '' : `?v=${version}`}`;
}

/** A short version of the avatar under `avatarKey`: its hash's prefix, or the generated one's version. */
export function teamAvatarVersion(avatarKey: string | null): string {
  if (avatarKey === null) return GENERATED_AVATAR_VERSION;
  return /\/([0-9a-f]{16})[0-9a-f]*\.\w+$/.exec(avatarKey)?.[1] ?? 'u';
}

function bucketOf(c: AppContext): R2Bucket {
  const bucket = c.env.ARTIFACTS;
  if (bucket === undefined) throw new Problem(503, 'storage-unavailable', 'Avatars cannot be stored now.');
  return bucket;
}

/** The R2 key of Team `teamId`'s uploaded avatar, or null for the generated one. */
export async function teamAvatarKey(c: AppContext, teamId: string): Promise<string | null> {
  const [row] = await c
    .get('db')
    .select({ avatarKey: teams.avatarKey })
    .from(teams)
    .where(eq(teams.publisherId, teamId));
  return row?.avatarKey ?? null;
}

const AVATAR_ERRORS: Record<Exclude<AvatarUpload, { ok: true }>['error'], [ProblemCode, string]> = {
  'empty-body': ['invalid-body', 'Choose an image.'],
  'avatar-too-large': ['payload-too-large', 'The image is too large.'],
  'unsupported-image': ['unsupported-media-type', 'Use a PNG, JPEG or WebP image.'],
};

/** Stores `bytes` as the Team's avatar, for those who may edit its settings; the previous upload is deleted. */
export async function putTeamAvatar(c: AppContext, actor: Actor, teamId: string, bytes: Uint8Array): Promise<string> {
  await requireTeamRole(c, teamId, actor, TEAM_PERMISSIONS.editSettings);
  const upload = await prepareAvatarUpload(teamId, bytes);
  if (!upload.ok) throw new Problem(upload.status, ...AVATAR_ERRORS[upload.error]);
  const bucket = bucketOf(c);
  const previous = await teamAvatarKey(c, teamId);
  await bucket.put(upload.avatarKey, bytes, { httpMetadata: { contentType: upload.type } });
  await setAvatarKey(c, actor, teamId, upload.avatarKey);
  if (previous !== null && previous !== upload.avatarKey) await bucket.delete(previous);
  return upload.avatarKey;
}

/** Goes back to the generated avatar. */
export async function removeTeamAvatar(c: AppContext, actor: Actor, teamId: string): Promise<void> {
  await requireTeamRole(c, teamId, actor, TEAM_PERMISSIONS.editSettings);
  const previous = await teamAvatarKey(c, teamId);
  if (previous === null) return;
  await setAvatarKey(c, actor, teamId, null);
  await bucketOf(c).delete(previous);
}

async function setAvatarKey(c: AppContext, actor: Actor, teamId: string, avatarKey: string | null) {
  const db = c.get('db');
  await db.batch([
    db.update(teams).set({ avatarKey }).where(eq(teams.publisherId, teamId)),
    auditStatement(c, {
      actorSub: actor.sub,
      publisherId: teamId,
      action: 'team.update',
      targetId: teamId,
      detail: { fields: ['avatar'] },
    }),
  ]);
}

/** The avatar of the active Team whose slug or ID is `slugOrId`, as a response, or `undefined` for no such Team. */
export async function teamAvatarResponse(c: AppContext, slugOrId: string): Promise<Response | undefined> {
  const [row] = await c
    .get('db')
    .select({ id: publishers.id, avatarKey: teams.avatarKey })
    .from(teams)
    .innerJoin(publishers, eq(publishers.id, teams.publisherId))
    .where(and(eq(publishers.slug, slugOrId.toLowerCase()), eq(publishers.status, 'active')));
  if (row === undefined) return undefined;
  const headers = {
    // A versioned address never changes; an unversioned one is what a label without the key asks for.
    'cache-control': c.req.query('v') === undefined ? 'public, max-age=300' : 'public, max-age=31536000, immutable',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    'x-content-type-options': 'nosniff',
    // The cross-origin isolated player shows it too.
    'cross-origin-resource-policy': 'cross-origin',
  };
  const object = row.avatarKey === null ? null : await c.env.ARTIFACTS?.get(row.avatarKey);
  if (object == null) {
    return new Response(generatedAvatarSVG(row.id), {
      headers: { ...headers, 'content-type': 'image/svg+xml; charset=utf-8' },
    });
  }
  return new Response(object.body, {
    headers: { ...headers, 'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream' },
  });
}
