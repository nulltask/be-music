import type { Context } from 'hono';
import { resolver } from 'hono-openapi';
import type { AppEnv } from '../app.ts';
import { errorResponse } from './schemas.ts';

/** How long a client waits after a 429: the limiter's period (`cloudflare.config.ts`). */
const RETRY_AFTER_SECONDS = '60';

/** The 429 of the web player's chart lists, for a route's OpenAPI description. */
export const rateLimited = {
  description: 'Too many reads; retry after `Retry-After` seconds.',
  content: { 'application/json': { schema: resolver(errorResponse(['rate-limited'])) } },
};

/** Counts one read of a chart list against `key` (`LIST_LIMITER`): the 429 to answer with, or `undefined` to go on. */
export async function limitListReads(c: Context<AppEnv>, key: string): Promise<Response | undefined> {
  if (c.env.LIST_LIMITER === undefined) return undefined;
  const { success } = await c.env.LIST_LIMITER.limit({ key });
  if (success) return undefined;
  return c.json({ error: 'rate-limited' }, 429, {
    'cache-control': 'private, no-store',
    'Retry-After': RETRY_AFTER_SECONDS,
  });
}
