import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { draftSteps, WEB_ONLY } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';

let env: Awaited<ReturnType<typeof startTestBindings>>['env'];
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;
let keys = 0;
const key = () => `discover-${(keys += 1)}`;

beforeAll(async () => {
  const bindings = await startTestBindings();
  env = bindings.env;
  dispose = bindings.dispose;
  registry = createTestRegistry(bindings.env);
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
    expect(Object.keys(page.publicationYears)).toEqual([second.id]);
    expect(page.publicationYears[second.id]).toBe(new Date(Number(page.nextCursor.split('.')[0])).getUTCFullYear());
    expect(page.starterEntries).toEqual([]);
    expect(page.nextCursor).toEqual(expect.any(String));

    expect(page.snapshotId).toMatch(/^[0-9a-f]{32}$/);
    const continuation = `/v0/discover/new?cursor=${page.nextCursor}`;
    expect((await registry.request(continuation + '&snapshotId=stale')).status).toBe(409);
    const rest = await json(await registry.request(continuation + `&snapshotId=${page.snapshotId}`));
    expect(rest.snapshotId).toBe(page.snapshotId);
    expect(await json(await registry.request(continuation))).toEqual(rest);
    const titles = rest.entries.map((entry: { title: string }) => entry.title);
    const pick = rest.entries.find((entry: { releaseId: string }) => entry.releaseId === first.id);
    const selected = pick.charts[0].chartId;
    env.DISCOVERY_STARTER_CHARTS = [pick.releaseId, pick.manifestDigest, selected].join(':');
    try {
      const reviewed = await json(await registry.request('/v0/discover/new?limit=1'));
      expect(reviewed.entries[0].releaseId).toBe(second.id);
      expect(reviewed.starterEntries).toMatchObject([{ releaseId: first.id, charts: [{ chartId: selected }] }]);
      expect(reviewed.starterEntries[0].charts).toHaveLength(1);
      env.DISCOVERY_STARTER_CHARTS = [pick.releaseId, '0'.repeat(64), selected].join(':');
      expect((await json(await registry.request('/v0/discover/new?limit=1'))).starterEntries).toEqual([]);
    } finally {
      delete env.DISCOVERY_STARTER_CHARTS;
    }
    expect(titles).toContain('Disc First');
    // An unlisted release is not listed.
    expect(titles).not.toContain('Disc Hidden');
    expect(rest.entries.find((entry: { title: string }) => entry.title === 'Disc First').releaseId).toBe(first.id);
    await published('disc-ann', 'Another release');
    expect((await registry.request(`/v0/discover/new?cursor=${page.nextCursor}`)).status).toBe(409);
    expect((await registry.request('/v0/discover/new?limit=0')).status).toBe(400);
    expect((await registry.request('/v0/discover/new?cursor=nope')).status).toBe(400);
  });

  test('discover and track search omit unlisted, private and withdrawn releases', async () => {
    const as = 'disc-visibility';
    const visible = await published(as, 'Boundary Visible');
    const hidden = await published(as, 'Boundary Hidden', 'unlisted');
    const restricted = await published(as, 'Boundary Private', 'private');
    const withdrawn = await published(as, 'Boundary Withdrawn');
    const feed = await json(await registry.request('/v0/discover/new?limit=1'));
    const entry = feed.entries[0];
    expect(entry.releaseId).toBe(withdrawn.id);
    env.DISCOVERY_STARTER_CHARTS = [entry.releaseId, entry.manifestDigest, entry.charts[0].chartId].join(':');
    try {
      expect((await json(await registry.request('/v0/discover/new'))).starterEntries).toHaveLength(1);
      expect(
        (
          await registry.request('/v0/releases/' + withdrawn.id + '/yank', {
            method: 'POST',
            as,
            json: { reason: 'withdrawn' },
          })
        ).status,
      ).toBe(200);
      for (const path of ['/v0/discover/new', '/v0/tracks?q=Boundary']) {
        const response = await registry.request(path);
        expect(response.status).toBe(200);
        const data = await response.text();
        expect(data).toContain(visible.id);
        for (const rejected of [hidden, restricted, withdrawn]) expect(data).not.toContain(rejected.id);
        expect(data).not.toMatch(/Boundary (Hidden|Private|Withdrawn)/);
      }
      expect((await json(await registry.request('/v0/discover/new'))).starterEntries).toEqual([]);
    } finally {
      delete env.DISCOVERY_STARTER_CHARTS;
    }
  }, 30000);

  test('lists the public Packages with their catalogs once published, page by page', async () => {
    const release = await published('disc-org', 'Disc Pack Song');
    const ownerPublisherId = await registry.artistOf('disc-org');
    const publishPackage = async (slug: string, visibility: 'public' | 'unlisted') => {
      const pkg = await json(
        await registry.request('/v0/packages', {
          method: 'POST',
          as: 'disc-org',
          key: key(),
          json: { ownerPublisherId, slug, title: slug, visibility },
        }),
      );
      const edited = await registry.request(`/v0/packages/${pkg.id}/draft`, {
        method: 'PATCH',
        as: 'disc-org',
        headers: { 'if-match': '"1"' },
        json: { entries: [{ releaseId: release.id }] },
      });
      expect(edited.status).toBe(200);
      const list = await json(await registry.request('/v0/discover/packages'));
      // A draft Package is not offered yet.
      expect(list.items.map((item: { id: string }) => item.id)).not.toContain(pkg.id);
      const publish = await registry.request(`/v0/packages/${pkg.id}/publish`, {
        method: 'POST',
        as: 'disc-org',
        key: key(),
        headers: { 'if-match': '"2"' },
      });
      expect(publish.status).toBe(201);
      await registry.runBackground();
      return pkg.id as string;
    };
    const first = await publishPackage('disc-first', 'public');
    await publishPackage('disc-unlisted', 'unlisted');
    const second = await publishPackage('disc-second', 'public');

    const response = await registry.request('/v0/discover/packages?limit=1');
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    const page = await json(response);
    expect(page.items).toEqual([
      {
        id: second,
        title: 'disc-second',
        owner: { name: expect.any(String) },
        catalogURL: expect.stringMatching(`/v0/catalogs/package/${second}$`),
      },
    ]);
    env.DISCOVERY_EVENT_PACKAGES = second;
    try {
      expect((await json(await registry.request('/v0/discover/packages?limit=1'))).items[0].event).toBe(true);
    } finally {
      delete env.DISCOVERY_EVENT_PACKAGES;
    }
    await publishPackage('disc-another-unlisted', 'unlisted');
    expect(page.snapshotId).toMatch(/^[0-9a-f]{32}$/);
    const continuation = `/v0/discover/packages?cursor=${page.nextCursor}`;
    expect((await registry.request(continuation + '&snapshotId=stale')).status).toBe(409);
    const rest = await json(await registry.request(continuation + `&snapshotId=${page.snapshotId}`));
    expect(rest.snapshotId).toBe(page.snapshotId);
    expect(await json(await registry.request(continuation))).toEqual(rest);
    expect(rest.items.map((item: { id: string }) => item.id)).toEqual([first]);
    expect(rest.nextCursor).toBeNull();
    const catalog = await registry.request(new URL(page.items[0].catalogURL).pathname);
    expect((await json(catalog)).entries[0].releaseId).toBe(release.id);
    await publishPackage('disc-third', 'public');
    expect((await registry.request(`/v0/discover/packages?cursor=${page.nextCursor}`)).status).toBe(409);
    expect((await registry.request('/v0/discover/packages?cursor=nope')).status).toBe(400);
  });
});
