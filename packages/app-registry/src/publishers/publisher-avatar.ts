import { artistAvatarURL } from '../browse/browse.ts';
import type { AppContext } from '../context.ts';
import { teamAvatarResponse } from './team-avatars.ts';

const ACCOUNTS_TIMEOUT_MS = 5000;

/**
 * The picture of a Publisher's avatar: an Artist's comes from Accounts, a Team's from the Registry. `undefined` when
 * there is none to read.
 */
export async function publisherAvatar(
  c: AppContext,
  publisher: { kind: 'artist' | 'team'; slug: string },
): Promise<Uint8Array | undefined> {
  try {
    const response =
      publisher.kind === 'team' ? await teamAvatarResponse(c, publisher.slug) : await artistAvatar(c, publisher.slug);
    return response?.ok ? new Uint8Array(await response.arrayBuffer()) : undefined;
  } catch (error) {
    console.warn('An avatar was not read', error);
    return undefined;
  }
}

async function artistAvatar(c: AppContext, slug: string): Promise<Response | undefined> {
  const url = artistAvatarURL(c.env.AUTH_ISSUER, slug);
  if (url === undefined) return undefined;
  const request = new Request(url, { signal: AbortSignal.timeout(ACCOUNTS_TIMEOUT_MS) });
  return c.env.ACCOUNTS ? c.env.ACCOUNTS.fetch(request) : fetch(request);
}
