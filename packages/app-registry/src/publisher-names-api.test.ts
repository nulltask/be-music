import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { processOutbox } from './catalogs/outbox.ts';
import type { Env } from './env.ts';
import { draftSteps } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);

afterAll(async () => dispose());

const json = async (response: Response) => (await response.json()) as Record<string, any>;

/** A request that must succeed, and its answer. */
async function send(path: string, init: Parameters<typeof registry.request>[1]) {
  const response = await registry.request(path, { key: steps.key(), ...init });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return json(response);
}

async function createTeam(owner: string, displayName: string) {
  await registry.artistOf(owner);
  return (await send('/v0/teams', { method: 'POST', as: owner, json: { displayName } })).id as string;
}

/**
 * A public Release of `publisherId` (the Artist of `as` by default) in every kind of native catalog, all of them
 * built: its Publisher's, its Track's, that of a Package of another Artist, and its chart's. Returns their paths.
 */
async function listedEverywhere(as: string, publisherId?: string) {
  const draft = await steps.readyDraft(as, publisherId === undefined ? {} : { publisherId });
  const release = await send(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility: 'public' },
  });
  await send(`/v0/releases/${release.id}/package-grants/public`, { method: 'PUT', as });
  const curator = `${as}-curator`;
  const pkg = await send('/v0/packages', {
    method: 'POST',
    as: curator,
    json: { ownerPublisherId: await registry.artistOf(curator), title: 'Picks' },
  });
  await send(`/v0/packages/${pkg.id}/draft`, {
    method: 'PATCH',
    as: curator,
    headers: { 'if-match': '"1"' },
    json: { entries: [{ releaseId: release.id }] },
  });
  await send(`/v0/packages/${pkg.id}/publish`, { method: 'POST', as: curator, headers: { 'if-match': '"2"' } });
  await registry.runBackground();
  const manifest = await json(await registry.request(new URL(release.manifestURL).pathname));
  const paths = {
    publisher: `/v0/catalogs/${publisherId === undefined ? 'artist' : 'team'}/${draft.publisherId}`,
    track: `/v0/catalogs/track/${manifest.trackId}`,
    package: `/v0/catalogs/package/${pkg.id}`,
    chart: `/v0/catalogs/chart/${manifest.charts[0].chartId}`,
  };
  await namesIn(paths);
  return { publisherId: draft.publisherId, paths };
}

/** The name each catalog gives the Publisher of its one entry. */
async function namesIn(paths: Record<string, string>) {
  const names: Record<string, string> = {};
  for (const [kind, path] of Object.entries(paths)) {
    names[kind] = (await json(await registry.request(path))).entries[0].publisher.name;
  }
  return names;
}

const everywhere = (name: string) => ({ publisher: name, track: name, package: name, chart: name });

/** The catalogs whose current snapshot still says `name`, whichever they are. */
async function catalogsSaying(name: string) {
  const rows = await env.DB.prepare(
    'select target_kind, target_id, snapshot_key from catalog_generations where snapshot_key is not null',
  ).all<{ target_kind: string; target_id: string; snapshot_key: string }>();
  const saying: string[] = [];
  for (const row of rows.results) {
    const text = await (await env.ARTIFACTS!.get(row.snapshot_key))!.text();
    if (text.includes(name)) saying.push(`${row.target_kind}:${row.target_id}`);
  }
  return saying;
}

/** The generation of every catalog, to tell which of them a change advanced. */
async function generations() {
  const rows = await env.DB.prepare('select target_kind, target_id, generation from catalog_generations').all();
  return rows.results;
}

describe("a Publisher's name in the catalogs", () => {
  test('follows a Team renamed through the API', async () => {
    const teamId = await createTeam('name-ann', 'First Name');
    const { paths } = await listedEverywhere('name-ann', teamId);
    expect(await namesIn(paths)).toEqual(everywhere('First Name'));

    await send(`/v0/teams/${teamId}`, { method: 'PATCH', as: 'name-ann', json: { displayName: 'Second Name' } });
    await registry.runBackground();
    expect(await catalogsSaying('First Name')).toEqual([]);
    expect(await namesIn(paths)).toEqual(everywhere('Second Name'));
    expect((await json(await registry.request(paths.publisher))).target.name).toBe('Second Name');

    // The catalogs hold no slug, so one that changes alone, or a name saved as it is, leaves them as they are.
    const before = await generations();
    const saved = { slug: 'name-ann-team', displayName: 'Second Name' };
    await send(`/v0/teams/${teamId}`, { method: 'PATCH', as: 'name-ann', json: saved });
    await registry.runBackground();
    expect(await json(await registry.request(`/v0/teams/${teamId}`))).toMatchObject(saved);
    expect(await generations()).toEqual(before);
  });

  test('stays as it is when the new slug is refused', async () => {
    const teamId = await createTeam('name-eve', 'Kept Name');
    const { paths } = await listedEverywhere('name-eve', teamId);
    await send('/v0/teams', { method: 'POST', as: 'name-eve', json: { slug: 'taken-team', displayName: 'Taken' } });
    const before = await generations();
    const refused = await registry.request(`/v0/teams/${teamId}`, {
      method: 'PATCH',
      as: 'name-eve',
      json: { slug: 'taken-team', displayName: 'Lost Name' },
    });
    expect(refused.status).toBe(409);
    await processOutbox({ env, now: registry.scanRunner.now });
    expect(await generations()).toEqual(before);
    expect(await namesIn(paths)).toEqual(everywhere('Kept Name'));
  });

  test("follows a Team renamed on the Team's page", async () => {
    const teamId = await createTeam('name-ben', 'Page Name');
    const { paths } = await listedEverywhere('name-ben', teamId);
    const form = new FormData();
    form.set('displayName', 'Next Page Name');
    const saved = await registry.request(`/teams/${teamId}/settings`, { method: 'POST', as: 'name-ben', body: form });
    expect(saved.status).toBe(303);
    await registry.runBackground();
    expect(await catalogsSaying('"Page Name"')).toEqual([]);
    expect(await namesIn(paths)).toEqual(everywhere('Next Page Name'));
  });

  test('follows an Artist renamed on Accounts, from the next run of the Cron Trigger', async () => {
    const { paths } = await listedEverywhere('name-cat');
    expect(await namesIn(paths)).toEqual(everywhere('NAME-CAT'));
    await registry.artistOf('name-cat', 'name-cat', 'Cat Renamed');
    await processOutbox({ env, now: registry.scanRunner.now });
    expect(await catalogsSaying('NAME-CAT"')).toEqual([]);
    expect(await namesIn(paths)).toEqual(everywhere('Cat Renamed'));
  });

  test('follows an Artist renamed while another Account takes its former handle', async () => {
    const { paths } = await listedEverywhere('name-dan');
    registry.profiles.set('name-dan', { handle: 'dan-moved', displayName: 'Dan Moved' });
    await registry.artistOf('name-dan-next', 'name-dan', 'Next Dan');
    await processOutbox({ env, now: registry.scanRunner.now });
    expect(await namesIn(paths)).toEqual(everywhere('Dan Moved'));
  });
});
