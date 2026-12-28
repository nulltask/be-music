import type { Actor, AppContext } from '../context.ts';
import type { TeamRole } from '../db/schema.ts';
import type { PublisherView } from './publishers.ts';
import { listMyPublishers, type MyPublishers } from './teams.ts';

/**
 * The Publisher an Account acts as on the author pages (its context): its own Artist or one of its Teams. The pages
 * start registrations, Packages, Courses and tables under it and list what it owns. The cookie only remembers the
 * choice; what the Account may do under a Publisher is checked on every operation.
 */
export const PUBLISHER_CONTEXT_COOKIE = 'registry-publisher';

/** A year: the choice stays until the Account changes it. */
export const PUBLISHER_CONTEXT_MAX_AGE = 365 * 24 * 60 * 60;

/** A Publisher the Account can act as; `role` is its role in a Team, absent for its own Artist. */
export type ContextPublisher = PublisherView & { role?: TeamRole };

export interface PublisherContext {
  /** The Publisher acted as. */
  current: ContextPublisher;
  /** Every Publisher the Account can act as: its Artist first, then its Teams by name. */
  options: ContextPublisher[];
}

/**
 * The context among `publishers`: the remembered Publisher while the Account can still act as it, else its Artist,
 * else its first Team. `undefined` when the Account has no Publisher at all.
 */
export function resolvePublisherContext(
  publishers: MyPublishers,
  rememberedId: string | undefined,
): PublisherContext | undefined {
  const options: ContextPublisher[] = [...(publishers.artist === null ? [] : [publishers.artist]), ...publishers.teams];
  const current = options.find((publisher) => publisher.id === rememberedId) ?? options[0];
  return current === undefined ? undefined : { current, options };
}

/** The value of cookie `name` in a `Cookie` header. */
export function cookieValue(header: string | undefined, name: string): string | undefined {
  for (const pair of (header ?? '').split(';')) {
    const at = pair.indexOf('=');
    if (at !== -1 && pair.slice(0, at).trim() === name) return pair.slice(at + 1).trim();
  }
  return undefined;
}

/** The `Set-Cookie` value that remembers `publisherId`; `secure` on HTTPS. */
export function publisherContextCookie(publisherId: string, secure: boolean): string {
  return `${PUBLISHER_CONTEXT_COOKIE}=${publisherId}; Path=/; Max-Age=${PUBLISHER_CONTEXT_MAX_AGE}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/**
 * Where a context switch returns to: the page it was made from, as a path of this site. Anything else (another site,
 * a protocol-relative URL) returns to the front page. The path is read as a browser reads it, which drops tabs and line
 * breaks, takes a backslash for a slash and resolves dot segments.
 */
export function contextReturnPath(returnTo: string | undefined): string {
  if (returnTo === undefined || !returnTo.startsWith('/')) return '/';
  try {
    const url = new URL(returnTo, 'https://registry.invalid');
    if (url.origin !== 'https://registry.invalid' || url.pathname.startsWith('//')) return '/';
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return '/';
  }
}

const contexts = new WeakMap<Request, Promise<PublisherContext | undefined>>();

/** The request's context, read once a request. */
export function publisherContextOf(c: AppContext, actor: Actor): Promise<PublisherContext | undefined> {
  let context = contexts.get(c.req.raw);
  if (context === undefined) {
    const remembered = cookieValue(c.req.header('cookie'), PUBLISHER_CONTEXT_COOKIE);
    context = listMyPublishers(c, actor).then((publishers) => resolvePublisherContext(publishers, remembered));
    contexts.set(c.req.raw, context);
  }
  return context;
}
