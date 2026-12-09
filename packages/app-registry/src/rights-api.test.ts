import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { DEFAULT_TERMS_VERSION } from './drafts/rights.ts';
import type { Env } from './env.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let keyCounter = 0;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  registry = createTestRegistry(env);
}, 60_000);

afterAll(async () => {
  await dispose();
});

const json = async (response: Response) => (await response.json()) as Record<string, any>;
const key = () => `rights-key-${(keyCounter += 1)}`;
const uses = { originalDownload: true, webPlayback: true, derivatives: true, bemuseDistribution: false };

async function draftOf(as: string) {
  const publisherId = await registry.artistOf(as);
  const draft = await json(
    await registry.request('/v0/drafts', {
      method: 'POST',
      as,
      key: key(),
      json: {
        publisherId,
        config: {
          rights: { webPlayback: true, originalDownload: false, derivatives: false, bemuseDistribution: true },
        },
      },
    }),
  );
  return draft.id as string;
}

describe('rights declarations', () => {
  test('records the role, uses, terms and declarer, and reports undeclared uses', async () => {
    const id = await draftOf('rights-ann');
    expect((await json(await registry.request(`/v0/drafts/${id}`, { as: 'rights-ann' }))).rights).toEqual({
      declaration: null,
      termsVersion: DEFAULT_TERMS_VERSION,
      missingUses: ['webPlayback', 'bemuseDistribution'],
    });
    const declared = await registry.request(`/v0/drafts/${id}/rights-declarations`, {
      method: 'POST',
      as: 'rights-ann',
      key: key(),
      json: { role: 'author', uses, termsVersion: DEFAULT_TERMS_VERSION, sourceURL: 'https://example.com/ignored' },
    });
    expect(declared.status).toBe(201);
    expect(await json(declared)).toMatchObject({
      role: 'author',
      uses,
      // Only an add-on names a main package.
      sourceURL: null,
      termsVersion: DEFAULT_TERMS_VERSION,
      declaredBy: 'rights-ann',
    });
    const draft = await json(await registry.request(`/v0/drafts/${id}`, { as: 'rights-ann' }));
    expect(draft.generation).toBe(1);
    expect(draft.rights).toMatchObject({ declaration: { role: 'author' }, missingUses: ['bemuseDistribution'] });
    const history = await json(await registry.request(`/v0/drafts/${id}/rights-declarations`, { as: 'rights-ann' }));
    expect(history.items).toHaveLength(1);
  });

  test('refuses a declaration under old terms', async () => {
    const id = await draftOf('rights-ben');
    const response = await registry.request(`/v0/drafts/${id}/rights-declarations`, {
      method: 'POST',
      as: 'rights-ben',
      key: key(),
      json: { role: 'author', uses, termsVersion: 'draft-0' },
    });
    expect(response.status).toBe(409);
    expect((await json(response)).code).toBe('terms-changed');
  });

  test('is private to those who may author the draft', async () => {
    const id = await draftOf('rights-cid');
    await registry.artistOf('rights-dee');
    const response = await registry.request(`/v0/drafts/${id}/rights-declarations`, {
      method: 'POST',
      as: 'rights-dee',
      key: key(),
      json: { role: 'author', uses, termsVersion: DEFAULT_TERMS_VERSION },
    });
    expect(response.status).toBe(404);
  });
});
