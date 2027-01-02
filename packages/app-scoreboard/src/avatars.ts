import { eq } from 'drizzle-orm';
import type { Database } from './db/client.ts';
import { profile } from './db/schema.ts';
import { profileChange } from './moderation/profiles.ts';
import { ISSUER_TIMEOUT_MS } from '@be-music/service-auth-client';
import type { Env } from './env.ts';
import {
  GENERATED_AVATAR_VERSION,
  generatedAvatarSVG,
  prepareAvatarUpload,
  type AvatarUpload,
} from '@be-music/service-avatar';
export {
  AVATAR_MAX_BYTES,
  GENERATED_AVATAR_VERSION,
  detectAvatarType,
  generatedAvatarSVG,
  type AvatarType,
  type AvatarUpload,
} from '@be-music/service-avatar';

/** The URL of a player's icon; the version (the upload's hash, or the generated icon's) busts caches on change. */
export function avatarURL(handle: string, avatarKey: string | null): string {
  if (avatarKey?.startsWith('https://')) return avatarKey;
  const version =
    avatarKey === null ? GENERATED_AVATAR_VERSION : (/\/([0-9a-f]{16})[0-9a-f]*\.\w+$/.exec(avatarKey)?.[1] ?? 'u');
  return `/players/${encodeURIComponent(handle)}/avatar?v=${version}`;
}

/** Stores an uploaded icon in R2 and points the profile at it; the previous upload is deleted. */
export async function putAvatar(
  db: Database,
  blobs: R2Bucket,
  userId: string,
  bytes: Uint8Array,
): Promise<AvatarUpload> {
  const upload = await prepareAvatarUpload(userId, bytes);
  if (!upload.ok) return upload;
  const { avatarKey, type } = upload;
  const current = await db.query.profile.findFirst({ where: eq(profile.userId, userId), columns: { avatarKey: true } });
  await blobs.put(avatarKey, bytes, { httpMetadata: { contentType: type } });
  await db.update(profile).set(profileChange({ avatarKey })).where(eq(profile.userId, userId));
  if (current?.avatarKey != null && current.avatarKey !== avatarKey) await blobs.delete(current.avatarKey);
  return { ok: true, avatarKey };
}

/** Goes back to the generated icon. */
export async function removeAvatar(db: Database, blobs: R2Bucket, userId: string): Promise<void> {
  const current = await db.query.profile.findFirst({ where: eq(profile.userId, userId), columns: { avatarKey: true } });
  await db
    .update(profile)
    .set(profileChange({ avatarKey: null }))
    .where(eq(profile.userId, userId));
  if (current?.avatarKey != null) await blobs.delete(current.avatarKey);
}

/**
 * A player's icon as a file: the picture Accounts serves, the one kept here, or the one generated from the account.
 * `undefined` when Accounts does not give it.
 */
export async function avatarFile(
  env: Pick<Env, 'ACCOUNTS' | 'BLOBS'>,
  player: { userId: string; avatarKey: string | null },
): Promise<Uint8Array | undefined> {
  const { userId, avatarKey } = player;
  if (avatarKey?.startsWith('https://')) {
    const request = new Request(avatarKey, { signal: AbortSignal.timeout(ISSUER_TIMEOUT_MS) });
    try {
      const response = await (env.ACCOUNTS ? env.ACCOUNTS.fetch(request) : fetch(request));
      return response.ok ? new Uint8Array(await response.arrayBuffer()) : undefined;
    } catch (error) {
      console.warn('Accounts did not give an avatar', error);
      return undefined;
    }
  }
  const object = avatarKey === null ? null : await env.BLOBS.get(avatarKey);
  if (object !== null) return new Uint8Array(await object.arrayBuffer());
  return new TextEncoder().encode(generatedAvatarSVG(userId));
}
