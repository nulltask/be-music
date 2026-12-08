import type { MiddlewareHandler } from 'hono';
import { currentActor, type AppEnv } from '../context.ts';
import type { Env } from '../env.ts';
import { Problem } from './problem.ts';

/** The kinds of request the Registry rate-limits (docs/registry-spec.md section 10), each with its own binding. */
export type LimitClass = 'upload' | 'publish' | 'report' | 'search' | 'draft' | 'retry';

const BINDINGS = {
  upload: 'UPLOAD_LIMITER',
  publish: 'PUBLISH_LIMITER',
  report: 'REPORT_LIMITER',
  search: 'SEARCH_LIMITER',
  draft: 'DRAFT_LIMITER',
  retry: 'RETRY_LIMITER',
} as const satisfies Record<LimitClass, keyof Env>;

const SEARCHED = /^\/v1\/(?:artists|organizations|compilations|courses|tables|tracks|charts\/resolve)$/;
/** The public lists of the pages, which run the same searches. */
const SEARCHED_PAGES = /^\/(?:artists|tracks|compilations|courses|difficulty-tables)$/;
const PUBLISHED = /^(?:\/v1)?\/(?:drafts|compilations|courses|tables)\/[^/]+\/(?:publish|editions)$/;

/** Which limit a request counts against, if any. */
export function limitClassOf(method: string, path: string): LimitClass | undefined {
  if (method === 'GET' || method === 'HEAD')
    return SEARCHED.test(path) || SEARCHED_PAGES.test(path) ? 'search' : undefined;
  if (method !== 'POST') return undefined;
  if (/^\/v1\/drafts\/[^/]+\/(?:uploads|upload-bundles)$/.test(path)) return 'upload';
  if (PUBLISHED.test(path)) return 'publish';
  if (path === '/v1/reports') return 'report';
  if (/^(?:\/v1)?\/drafts$/.test(path)) return 'draft';
  if (/^(?:\/v1)?\/jobs\/[^/]+\/retry$/.test(path)) return 'retry';
  return undefined;
}

/**
 * Counts each limited request against its binding (Cloudflare's rate limiting, per location), keyed by the signed-in
 * Account or, signed out, the client's address; over the limit it answers 429. Without the binding nothing is limited,
 * as in tests and local runs.
 */
export const rateLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  const kind = limitClassOf(c.req.method, c.req.path);
  const limiter = kind === undefined ? undefined : c.env[BINDINGS[kind]];
  if (kind !== undefined && limiter !== undefined) {
    const actor = await currentActor(c);
    const key = actor === null ? `ip:${c.req.header('cf-connecting-ip') ?? 'unknown'}` : `sub:${actor.sub}`;
    const { success } = await limiter.limit({ key });
    if (!success) throw new Problem(429, 'rate-limited', 'Too many requests; wait a minute and try again.');
  }
  await next();
};
