import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { createApp } from '../app.ts';
import type { AccountProfile, Actor } from '../context.ts';
import type { Env } from '../env.ts';
import { Problem } from '../http/problem.ts';

const MIGRATIONS_DIR = join(import.meta.dirname, '../..', 'migrations');
export const ORIGIN = 'http://localhost';

/** A workerd-backed D1 database with every migration applied, and the staging R2 bucket (test only). */
export async function startTestBindings(): Promise<{ env: Env; dispose: () => Promise<void> }> {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default {}',
      compatibilityDate: '2026-10-01',
      d1Databases: ['DB'],
      r2Buckets: ['STAGING', 'ARTIFACTS'],
    }),
  );
  const DB = (await mf.getD1Database('DB')) as unknown as D1Database;
  const STAGING = (await mf.getR2Bucket('STAGING')) as unknown as R2Bucket;
  const ARTIFACTS = (await mf.getR2Bucket('ARTIFACTS')) as unknown as R2Bucket;
  const files = (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql')).sort();
  for (const file of files) {
    const text = await readFile(join(MIGRATIONS_DIR, file), 'utf8');
    for (const statement of text.split('--> statement-breakpoint')) {
      if (statement.trim().length > 0) await DB.prepare(statement).run();
    }
  }
  return { env: { DB, STAGING, ARTIFACTS, SESSION_SECRET: 'test-session-secret' }, dispose: () => mf.dispose() };
}

/**
 * The app with a test clock, counting randomness and a fake Accounts: `x-test-sub` names the signed-in Account,
 * `x-test-guest: 1` makes it a guest, and `profiles` holds what Accounts answers for each `sub`.
 */
export function createTestRegistry(env: Env) {
  const profiles = new Map<string, AccountProfile>();
  const state = {
    clock: Date.UTC(2026, 11, 7),
    counter: 0,
    accountsDown: false,
    background: [] as (() => Promise<unknown>)[],
    /** Every conversion the fake Container ran: recipe, input extension and input text. */
    conversions: [] as { recipeId: string; inputExtension: string; input: string }[],
  };
  const app = createApp({
    now: () => (state.clock += 1000),
    randomBytes: (length) => {
      state.counter += 1;
      const bytes = new Uint8Array(length);
      new DataView(bytes.buffer).setUint32(0, state.counter);
      return bytes;
    },
    authenticate: async (request): Promise<Actor | null> => {
      const sub = request.headers.get('x-test-sub');
      return sub === null ? null : { sub, anonymous: request.headers.get('x-test-guest') === '1' };
    },
    // A Container that "converts" by tagging the input, so a test can tell converted bytes from the source.
    converter: {
      convert: async (recipeId, inputExtension, bytes) => {
        const input = new TextDecoder().decode(bytes);
        state.conversions.push({ recipeId, inputExtension, input });
        return new TextEncoder().encode(`OggS:${input}`);
      },
    },
    // Work after the response waits for `runBackground`, so a test sees the state before it and then after it.
    runInBackground: (_c, task) => {
      state.background.push(task);
    },
    fetchProfile: async (_env, sub) => {
      const profile = profiles.get(sub);
      if (state.accountsDown || profile === undefined) {
        throw new Problem(503, 'accounts-unavailable', 'Accounts did not answer.');
      }
      return profile;
    },
  });
  const request = (path: string, init: RequestInit & { as?: string; json?: unknown; key?: string } = {}) => {
    const headers = new Headers(init.headers);
    if (init.as !== undefined) headers.set('x-test-sub', init.as);
    if (init.json !== undefined) headers.set('content-type', 'application/json');
    if (init.key !== undefined) headers.set('idempotency-key', init.key);
    if (init.method !== undefined && init.method !== 'GET' && !headers.has('origin')) headers.set('origin', ORIGIN);
    const body = init.json === undefined ? init.body : JSON.stringify(init.json);
    return Promise.resolve(app.request(`${ORIGIN}${path}`, { ...init, headers, body }, env));
  };
  /** Signs `sub` in with an Accounts profile and opens its Artist; returns the Artist's ID. */
  const artistOf = async (sub: string, handle = sub, displayName = sub.toUpperCase()): Promise<string> => {
    profiles.set(sub, { handle, displayName });
    const response = await request('/v1/me/artist', { as: sub });
    if (response.status !== 200) throw new Error(`artist of ${sub}: ${response.status} ${await response.text()}`);
    return ((await response.json()) as { id: string }).id;
  };
  const runBackground = async () => {
    const tasks = state.background.splice(0);
    for (const task of tasks) await task();
  };
  /** The job runner the scheduled sweep uses, on the test clock. */
  const scanRunner = {
    env,
    now: () => (state.clock += 1000),
    randomBytes: (length: number) => crypto.getRandomValues(new Uint8Array(length)),
  };
  return { app, profiles, state, request, artistOf, runBackground, scanRunner };
}
