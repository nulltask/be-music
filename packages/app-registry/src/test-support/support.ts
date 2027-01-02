import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { LinkCard, LinkCardPictures } from '@be-music/service-link-preview';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { createApp } from '../app.ts';
import type { AccountProfile, Actor } from '../context.ts';
import type { Env } from '../env.ts';
import { Problem } from '../http/problem.ts';
import { analyzeLargeChart, largeChartHeaderLine } from '../scan/large-chart.ts';
import { sha256Hex } from '@be-music/shared-utils/hash';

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
export function createTestRegistry(env: Env, options: { now?: () => number } = {}) {
  const profiles = new Map<string, AccountProfile>();
  const state = {
    clock: Date.UTC(2026, 11, 7),
    counter: 0,
    accountsDown: false,
    background: [] as (() => Promise<unknown>)[],
    /** Every conversion the fake Container ran: recipe, input extension and input text. */
    conversions: [] as { recipeId: string; inputExtension: string; input: string }[],
    /** Every call to the fake video Container: recipe, input extension, source and what it answered. */
    videoCalls: [] as { recipeId: string; inputExtension: string; sourceSha256: string; state: string }[],
    videoProbes: [] as { inputExtension: string; input: string }[],
    /** The charts the Container analyzed, by path. */
    largeCharts: [] as string[],
    /** Every link-preview picture drawn. */
    cards: [] as { card: LinkCard; pictures: LinkCardPictures }[],
  };
  const app = createApp({
    // A second a call, so every time read is later than the last; a measurement passes the real clock.
    now: options.now ?? (() => (state.clock += 1000)),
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
    // A Container that "converts" by tagging the input, so a test can tell converted bytes from the source. A web
    // recipe's output is short, as a real one's is, and so is the Vorbis of a long input (a short one keeps its text,
    // which the Bemuse tests read back); an input that says `corrupt` fails as FFmpeg does on a bad file.
    converter: {
      convert: async (recipeId, inputExtension, bytes) => {
        const input = new TextDecoder().decode(bytes);
        state.conversions.push({ recipeId, inputExtension, input });
        if (input.includes('corrupt')) throw new Error('ffmpeg exited with 183: Invalid data found');
        const output =
          recipeId.startsWith('web-') || input.length > 32
            ? `${recipeId}:${sha256Hex(input).slice(0, 8)}`
            : `OggS:${input}`;
        return new TextEncoder().encode(output);
      },
    },
    // A video Container that needs two calls a video, as a real one needs many: the first starts the conversion, the
    // second stores the result under the given prefix. A source that says `corrupt` fails as FFmpeg does.
    videoConverter: {
      pollMs: 0,
      // A video says its frame size in its text (`640x480`); one that says none cannot be measured.
      probe: async ({ inputExtension, sourceKey }) => {
        const input = await (await env.ARTIFACTS!.get(sourceKey))!.text();
        state.videoProbes.push({ inputExtension, input });
        const match = /(\d+)x(\d+)/.exec(input);
        return match === null ? undefined : { width: Number(match[1]), height: Number(match[2]) };
      },
      // The real analysis, over the stream the Durable Object would send.
      analyzeChart: async (request) => {
        state.largeCharts.push(request.chart.path);
        const bucket = request.source.bucket === 'staging' ? env.STAGING! : env.ARTIFACTS!;
        const chart = await (await bucket.get(request.source.key))!.arrayBuffer();
        const input = await new Blob([largeChartHeaderLine(request), chart]).arrayBuffer();
        return analyzeLargeChart(new Uint8Array(input));
      },
      advance: async ({ recipeId, inputExtension, sourceSha256, sourceKey, outputKeyPrefix }) => {
        const record = (answer: { state: string }) =>
          state.videoCalls.push({ recipeId, inputExtension, sourceSha256, state: answer.state });
        const started = state.videoCalls.some(
          (call) => call.recipeId === recipeId && call.sourceSha256 === sourceSha256,
        );
        const running = { state: 'running' as const };
        if (!started) return (record(running), running);
        const input = await (await env.ARTIFACTS!.get(sourceKey))!.text();
        if (input.includes('corrupt')) {
          const failed = { state: 'failed' as const, reason: 'ffmpeg exited with 183: Invalid data found' };
          return (record(failed), failed);
        }
        const output = `${recipeId}:${sha256Hex(input).slice(0, 8)}`;
        const sha256 = sha256Hex(output);
        await env.ARTIFACTS!.put(`${outputKeyPrefix}${sha256}`, output);
        const done = { state: 'done' as const, sha256, size: output.length };
        return (record(done), done);
      },
    },
    // Work after the response waits for `runBackground`, so a test sees the state before it and then after it.
    runInBackground: (_c, task) => {
      state.background.push(task);
    },
    // Stands in for the drawing, which the card package tests: what a card shows is what a page's test reads.
    drawLinkCard: async (card, pictures = {}) => {
      state.cards.push({ card, pictures });
      return Uint8Array.of(0x89, 0x50, 0x4e, 0x47);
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
    const response = await request('/v0/me/artist', { as: sub });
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

/**
 * A RIFF/WAVE file as text, for the drafts a test uploads as strings: 8 kHz mono 8-bit, so every header byte is ASCII,
 * with `ms` milliseconds of `fill`. A length whose sizes have a byte over 0x7f does not survive an upload as UTF-8.
 */
export function wavText(ms: number, fill = 'a'): string {
  const le = (value: number, bytes: number) =>
    String.fromCharCode(...Array.from({ length: bytes }, (_, index) => (value >> (8 * index)) & 0xff));
  const data = fill.repeat(Math.ceil((ms * 8) / fill.length)).slice(0, ms * 8);
  const fmt = `${le(1, 2)}${le(1, 2)}${le(8000, 4)}${le(8000, 4)}${le(1, 2)}${le(8, 2)}`;
  return `RIFF${le(36 + data.length, 4)}WAVEfmt ${le(16, 4)}${fmt}data${le(data.length, 4)}${data}`;
}

/** A BMP header as text, with `bitsPerPixel` and `pixels` after it. */
export function bmpText(bitsPerPixel: number, pixels = 'p'.repeat(64)): string {
  const le = (value: number, bytes: number) =>
    String.fromCharCode(...Array.from({ length: bytes }, (_, index) => (value >> (8 * index)) & 0xff));
  const info = `${le(40, 4)}${le(4, 4)}${le(4, 4)}${le(1, 2)}${le(bitsPerPixel, 2)}${le(0, 24)}`;
  return `BM${le(54 + pixels.length, 4)}${le(0, 4)}${le(54, 4)}${info}${pixels}`;
}
