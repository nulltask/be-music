import type { Context } from 'hono';
import { createUUIDv7, UUID_V7_RANDOM_BYTES } from '@be-music/registry-schema';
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
  authenticate: (request: Request, env: Env) => Promise<Actor | null>;
  fetchProfile: (env: Env, sub: string) => Promise<AccountProfile>;
  /** Converts media; omitted, the bound Container (`CONVERTER`) does, if any. */
  converter?: import('./convert/converter.ts').Converter;
  /** Converts videos; omitted, the bound video Container (`VIDEO_CONVERTER`) does, if any. */
  videoConverter?: import('./convert/converter.ts').VideoConverter;
  /** Runs work after the response, as `waitUntil` does; a failure is only logged. */
  runInBackground: (c: AppContext, task: () => Promise<unknown>) => void;
}

interface Variables {
  db: Database;
  requestId: string;
  deps: RegistryDependencies;
  /** Undefined until the first `currentActor`, then the answer for the rest of the request. */
  actor: Actor | null | undefined;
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

export async function currentActor(c: AppContext): Promise<Actor | null> {
  let actor = c.get('actor');
  if (actor === undefined) {
    actor = await c.get('deps').authenticate(c.req.raw, c.env);
    c.set('actor', actor);
  }
  return actor;
}

/** The signed-in, non-guest Account an update needs: 401 without a session, 403 for a guest. */
export async function requireAccount(c: AppContext): Promise<Actor> {
  const actor = await currentActor(c);
  if (actor === null) throw new Problem(401, 'sign-in-required', 'Sign in to Be-Music first.');
  if (actor.anonymous) {
    throw new Problem(403, 'account-required', 'A guest cannot publish; sign in with an account first.');
  }
  return actor;
}
