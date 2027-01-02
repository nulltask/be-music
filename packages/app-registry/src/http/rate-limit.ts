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

const SEARCHED = /^\/v0\/(?:artists|teams|packages|courses|tables|tracks|charts\/resolve)$/;
/** The public lists of the pages, which run the same searches. */
const SEARCHED_PAGES = /^\/(?:artists|tracks|packages|courses|difficulty-tables)$/;
const PUBLISHED = /^(?:\/v0)?\/(?:drafts|packages|courses|tables)\/[^/]+\/(?:publish|editions)$/;
/** Offering works to another Publisher, which tells its people each time. */
const OFFERED = '/studio/transfers';

/** The API's report and the form of the report page. */
const REPORTED = /^\/(?:v0\/reports|report\/[^/]+)$/;
/** Every request that starts a draft: a new one, a registration with its declaration, and the update of a release. */
const STARTED = /^(?:(?:\/v0)?\/drafts|\/v0\/registrations|\/drafts\/[^/]+\/update)$/;

/** Which limit a request counts against, if any. */
export function limitClassOf(method: string, path: string): LimitClass | undefined {
  if (method === 'GET' || method === 'HEAD')
    return SEARCHED.test(path) || SEARCHED_PAGES.test(path) ? 'search' : undefined;
  if (method !== 'POST') return undefined;
  if (/^\/v0\/drafts\/[^/]+\/(?:uploads|upload-bundles|upload-claims|upload-removals)$/.test(path)) return 'upload';
  if (PUBLISHED.test(path) || path === OFFERED) return 'publish';
  if (REPORTED.test(path)) return 'report';
  if (STARTED.test(path)) return 'draft';
  if (/^(?:\/v0)?\/jobs\/[^/]+\/retry$/.test(path)) return 'retry';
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
