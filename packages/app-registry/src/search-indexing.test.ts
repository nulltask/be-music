import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { startTestBindings } from './test-support/support.ts';

const REGISTRY = 'https://registry.test';
const CONTENT = 'https://content.test';
let env: Env;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
}, 60_000);

afterAll(async () => {
  await dispose();
});

const request = async (url: string, environment: string | undefined, init?: RequestInit) =>
  createApp().request(url, init, {
    ...env,
    SHOW_COURSES_AND_TABLES: 'true',
    PUBLIC_ORIGIN: REGISTRY,
    USER_CONTENT_ORIGIN: CONTENT,
    REGISTRY_ENVIRONMENT: environment,
  });

describe('X-Robots-Tag', () => {
  test.each([
    ['a page', `${REGISTRY}/difficulty-tables`, 200],
    ['a catalog preflight', `${REGISTRY}/bemuse/index.json`, 204, { method: 'OPTIONS' }],
    ['a redirect', `${REGISTRY}/tables/some-table`, 301],
    ['a missing table', `${REGISTRY}/tables/missing/header.json`, 404],
    ['the content host', `${CONTENT}/missing`, 404],
  ] as const)('keeps %s of the preview out of search engines, and only there', async (_name, url, status, init?) => {
    const preview = await request(url, 'preview', init);
    expect(preview.status).toBe(status);
    expect(preview.headers.get('x-robots-tag')).toBe('noindex');
    for (const environment of ['production', undefined]) {
      expect((await request(url, environment, init)).headers.has('x-robots-tag')).toBe(false);
    }
  });
});
