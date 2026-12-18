import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from '../env.ts';
import { draftSteps, WEB_ONLY } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';
import { parseStarterPackages } from './discover.ts';

let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;
let keys = 0;
const key = () => `discover-${(keys += 1)}`;

beforeAll(async () => {
  const bindings = await startTestBindings();
  const env: Env = { ...bindings.env, STARTER_PACKAGES: 'disc-missing, disc-starter' };
  dispose = bindings.dispose;
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);

afterAll(async () => {
  await dispose();
});

const json = async (response: Response) => (await response.json()) as Record<string, any>;

async function published(as: string, title: string, visibility = 'public') {
  const draft = await steps.readyDraft(as, { rights: WEB_ONLY, config: { track: { title, artist: as } } });
  const response = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility },
  });
  if (response.status !== 201) throw new Error(`publish: ${response.status} ${await response.text()}`);
  await registry.runBackground();
  return json(response);
}

describe('parseStarterPackages', () => {
  test('reads slugs and IDs separated by commas or spaces', () => {
    expect(parseStarterPackages(undefined)).toEqual([]);
    expect(parseStarterPackages(' a, b  c,,')).toEqual(['a', 'b', 'c']);
  });
});

describe('discover', () => {
  test('lists the newest public releases as catalog entries, page by page', async () => {
    const first = await published('disc-ann', 'Disc First');
    await published('disc-ann', 'Disc Hidden', 'unlisted');
    const second = await published('disc-ben', 'Disc Second');

    const response = await registry.request('/v0/discover/new?limit=1');
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    const page = await json(response);
    expect(page.issuer).toEqual(expect.any(String));
    // Newest first, with the charts a catalog entry carries, so the player lists them without reading the manifest.
    expect(page.entries).toHaveLength(1);
    expect(page.entries[0]).toMatchObject({ releaseId: second.id, title: 'Disc Second' });
    expect(page.entries[0].charts.length).toBeGreaterThan(0);
    expect(page.nextCursor).toEqual(expect.any(String));

    const rest = await json(await registry.request(`/v0/discover/new?cursor=${page.nextCursor}`));
    const titles = rest.entries.map((entry: { title: string }) => entry.title);
    expect(titles).toContain('Disc First');
    // An unlisted release is not listed.
    expect(titles).not.toContain('Disc Hidden');
    expect(rest.entries.find((entry: { title: string }) => entry.title === 'Disc First').releaseId).toBe(first.id);
    expect((await registry.request('/v0/discover/new?limit=0')).status).toBe(400);
    expect((await registry.request('/v0/discover/new?cursor=nope')).status).toBe(400);
  });

  test('lists the starter Packages the configuration names, once published', async () => {
    const release = await published('disc-org', 'Disc Starter Song');
    const created = await registry.request('/v0/packages', {
      method: 'POST',
      as: 'disc-org',
      key: key(),
      json: { ownerPublisherId: await registry.artistOf('disc-org'), slug: 'disc-starter', title: 'Disc Starter' },
    });
    const pkg = await json(created);
    // A draft Package is not offered yet; a name that matches nothing is left out.
    expect(await json(await registry.request('/v0/discover/starter'))).toEqual({ packages: [] });

    const edited = await registry.request(`/v0/packages/${pkg.id}/draft`, {
      method: 'PATCH',
      as: 'disc-org',
      headers: { 'if-match': '"1"' },
      json: { entries: [{ releaseId: release.id }] },
    });
    expect(edited.status).toBe(200);
    const publish = await registry.request(`/v0/packages/${pkg.id}/publish`, {
      method: 'POST',
      as: 'disc-org',
      key: key(),
      headers: { 'if-match': '"2"' },
    });
    expect(publish.status).toBe(201);
    await registry.runBackground();

    const starter = await json(await registry.request('/v0/discover/starter'));
    expect(starter.packages).toEqual([
      { id: pkg.id, name: 'Disc Starter', catalogURL: expect.stringMatching(`/v0/catalogs/package/${pkg.id}$`) },
    ]);
    const catalog = await registry.request(new URL(starter.packages[0].catalogURL).pathname);
    expect((await json(catalog)).entries[0].releaseId).toBe(release.id);
  });
});
