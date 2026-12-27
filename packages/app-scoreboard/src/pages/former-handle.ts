import type { Context } from 'hono';
import type { AppEnv } from '../app.ts';
import { openDatabase } from '../db/client.ts';
import { resolveFormerHandle } from '../profiles.ts';

/**
 * Sends an address under a handle its player has since changed (`/players/<handle>…`) to the same address under the
 * current handle, query kept; undefined when nobody left the handle. A player may take a former handle back, which turns
 * the redirect around, so the answer is checked every time: a permanent redirect kept without a limit would send the
 * browser in circles between the two.
 */
export async function redirectFormerHandle(c: Context<AppEnv>, handle: string): Promise<Response | undefined> {
  const current = await resolveFormerHandle(openDatabase(c.env.DB), handle);
  if (current === undefined) return undefined;
  const url = new URL(c.req.url);
  const path = url.pathname.replace(/^\/players\/[^/]+/u, `/players/${encodeURIComponent(current)}`);
  c.header('cache-control', 'no-cache');
  return c.redirect(`${path}${url.search}`, 301);
}
