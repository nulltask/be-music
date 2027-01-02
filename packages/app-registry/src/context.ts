import { errorReason } from '@be-music/service-auth-client/error-log';
import type { Context } from 'hono';
import { createUUIDv7, UUID_V7_RANDOM_BYTES } from '@be-music/registry-schema';
import { IssuerUnavailableError } from '@be-music/service-auth-client';
import type { Database } from './db/client.ts';
import type { Env } from './env.ts';
import { Problem } from './http/problem.ts';

/** The signed-in Account, by its OIDC `sub`. Guests can read but not author. */
export interface Actor {
  sub: string;
  anonymous: boolean;
}

/** The Accounts public profile an Artist projects (ADR 0009); the Registry never edits it. */
export interface AccountProfile {
  handle: string;
  displayName: string;
  /** The avatar Accounts serves for the profile, when it named one on its own origin. */
  avatarURL?: string;
}

/** What the Worker takes from its surroundings, so tests can replace the clock, randomness and Accounts. */
export interface RegistryDependencies {
  now: () => number;
  randomBytes: (length: number) => Uint8Array;
  /** Null when nobody is signed in; throws `IssuerUnavailableError` while Accounts cannot confirm who is. */
  authenticate: (request: Request, env: Env) => Promise<Actor | null>;
  fetchProfile: (env: Env, sub: string) => Promise<AccountProfile>;
  /** Converts media; omitted, the bound Container (`CONVERTER`) does, if any. */
  converter?: import('./convert/converter.ts').Converter;
  /** Converts videos; omitted, the bound video Container (`VIDEO_CONVERTER`) does, if any. */
  videoConverter?: import('./convert/converter.ts').VideoConverter;
  /** Draws the pictures of the pages' link previews; omitted, the Registry's one picture stands in for each. */
  drawLinkCard?: import('@be-music/service-link-preview').DrawLinkCard;
  /** Runs work after the response, as `waitUntil` does; a failure is only logged. */
  runInBackground: (c: AppContext, task: () => Promise<unknown>) => void;
}

interface Variables {
  db: Database;
  requestId: string;
  deps: RegistryDependencies;
  /** Undefined until the first `currentActor`, then the answer for the rest of the request. */
  actor: Actor | null | undefined;
  /** Whether `actor` is null because Accounts could not confirm the sign-in the request brings. */
  accountsUnavailable: boolean | undefined;
}

export type AppEnv = { Bindings: Env; Variables: Variables };
export type AppContext = Context<AppEnv>;

type DataVariables = Pick<Variables, 'db' | 'requestId'> & {
  deps: Pick<RegistryDependencies, 'now' | 'randomBytes'>;
};

export interface RegistryData {
  env: Env;
  get<Key extends keyof DataVariables>(key: Key): DataVariables[Key];
}

export function newId(c: RegistryData): string {
  const { now, randomBytes } = c.get('deps');
  return createUUIDv7(now(), randomBytes(UUID_V7_RANDOM_BYTES));
}

/**
 * The Account a request is from; null when nobody is signed in, and too while Accounts cannot confirm the sign-in it
 * brings. The request then reads what anyone may read, and {@link signInRequired} refuses the rest.
 */
export async function currentActor(c: AppContext): Promise<Actor | null> {
  let actor = c.get('actor');
  if (actor === undefined) {
    try {
      actor = await c.get('deps').authenticate(c.req.raw, c.env);
    } catch (error) {
      if (!(error instanceof IssuerUnavailableError)) throw error;
      console.warn(`Accounts could not confirm a sign-in: ${errorReason(error)}`);
      actor = null;
      c.set('accountsUnavailable', true);
    }
    c.set('actor', actor);
  }
  return actor;
}

/**
 * The refusal of a request that needs an Account when {@link currentActor} has none. A sign-in that could not be checked
 * may be fine, so it is a 503: a client told 401 would sign its user in again.
 */
export function signInRequired(c: AppContext): Problem {
  return c.get('accountsUnavailable')
    ? new Problem(503, 'accounts-unavailable', 'Accounts could not confirm the sign-in.')
    : new Problem(401, 'sign-in-required', 'Sign in to Be-Music first.');
}

/** The signed-in, non-guest Account an update needs: {@link signInRequired} without a session, 403 for a guest. */
export async function requireAccount(c: AppContext): Promise<Actor> {
  const actor = await currentActor(c);
  if (actor === null) throw signInRequired(c);
  if (actor.anonymous) {
    throw new Problem(403, 'account-required', 'A guest cannot publish; sign in with an account first.');
  }
  return actor;
}
