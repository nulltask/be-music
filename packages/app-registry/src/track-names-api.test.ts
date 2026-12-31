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

interface Names {
  title: string;
  artist: string;
  genre?: string;
}

interface Published {
  id: string;
  distributionId: string;
  trackId: string;
  chartId: string;
}

/** A Release named `names`: a new Track's, the next revision of `of`, or an add-on of the Release `addOnOf`. */
async function publish(
  as: string,
  names: Names,
  options: { of?: Published; addOnOf?: Published; visibility?: string } = {},
): Promise<Published> {
  const { of, addOnOf, visibility = 'public' } = options;
  const draft = await steps.readyDraft(as, {
    config: { track: names },
    ...(of === undefined ? {} : { distributionId: of.distributionId }),
  });
  if (addOnOf !== undefined) {
    await env.DB.prepare('update drafts set add_on_release_id = ? where id = ?').bind(addOnOf.id, draft.id).run();
  }
  const release = await send(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility },
  });
  await registry.runBackground();
  const row = await env.DB.prepare(
    `select d.track_id, cr.chart_id from distributions d join release_charts rc on rc.release_id = ?1
       join chart_revisions cr on cr.id = rc.chart_revision_id where d.id = ?2`,
  )
    .bind(release.id, release.distributionId)
    .first<{ track_id: string; chart_id: string }>();
  return { id: release.id, distributionId: release.distributionId, trackId: row!.track_id, chartId: row!.chart_id };
}

const setAddOnPolicy = (trackId: string, policy: string) =>
  env.DB.prepare('update tracks set add_on_policy = ? where id = ?').bind(policy, trackId).run();

const namesOf = async (trackId: string) =>
  env.DB.prepare('select title, artist, genre from tracks where id = ?').bind(trackId).first<Names>();

const found = async (q: string) =>
  (await json(await registry.request(`/v0/tracks?q=${encodeURIComponent(q)}`))).items.map(
    ({ id }: { id: string }) => id,
  );

/** The catalogs whose current snapshot says `name`, whichever they are. */
async function catalogsSaying(name: string) {
  const rows = await env.DB.prepare(
    'select target_kind, snapshot_key from catalog_generations where snapshot_key is not null order by target_kind',
  ).all<{ target_kind: string; snapshot_key: string }>();
  const saying: string[] = [];
  for (const row of rows.results) {
    if ((await (await env.ARTIFACTS!.get(row.snapshot_key))!.text()).includes(name)) saying.push(row.target_kind);
  }
  return saying;
}

/** A published Package of another Artist whose Edition names the Release. */
async function packageOf(curator: string, owner: string, release: Published) {
  await send(`/v0/releases/${release.id}/package-grants/public`, { method: 'PUT', as: owner });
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
  return pkg.id as string;
}

describe("a Track's names", () => {
  test('follow the next revision, in the search and in every catalog that lists the Track', async () => {
    const first = await publish('track-ann', { title: 'Ann Frist', artist: 'Ann', genre: 'TECNO' });
    await setAddOnPolicy(first.trackId, 'open');
    const guest = await publish('track-ann-guest', { title: 'Ignored', artist: 'Guest' }, { addOnOf: first });
    expect(guest.trackId).toBe(first.trackId);
    const packageId = await packageOf('track-ann-curator', 'track-ann', first);
    const paths = [
      `/v0/catalogs/artist/${await registry.artistOf('track-ann')}`,
      `/v0/catalogs/artist/${await registry.artistOf('track-ann-guest')}`,
      `/v0/catalogs/track/${first.trackId}`,
      `/v0/catalogs/package/${packageId}`,
      `/v0/catalogs/chart/${first.chartId}`,
      `/v0/catalogs/chart/${guest.chartId}`,
    ];
    for (const path of paths) expect((await json(await registry.request(path))).entries[0].title).toBe('Ann Frist');

    const names = { title: 'Ann Ｆｉｒｓｔ', artist: 'Ann & Co', genre: 'TECHNO' };
    await publish('track-ann', names, { of: first });
    expect(await namesOf(first.trackId)).toEqual(names);
    expect(await json(await registry.request(`/v0/tracks/${first.trackId}`))).toMatchObject(names);
    expect(await found('ann first')).toEqual([first.trackId]);
    expect(await found('techno')).toEqual([first.trackId]);
    expect(await found('ann frist')).toEqual([]);
    expect(await found('tecno')).toEqual([]);
    expect(await catalogsSaying('Ann Frist')).toEqual([]);
    for (const path of paths) {
      expect((await json(await registry.request(path))).entries[0]).toMatchObject({
        title: names.title,
        artist: names.artist,
      });
    }
  });

  test('are kept when the revision says the same, without building other catalogs again', async () => {
    const names = { title: 'Ben Same', artist: 'Ben' };
    const first = await publish('track-ben', names);
    const packageId = await packageOf('track-ben-curator', 'track-ben', first);
    const generation = () =>
      env.DB.prepare(`select generation from catalog_generations where target_kind = 'package' and target_id = ?`)
        .bind(packageId)
        .first<number>('generation');
    const before = await generation();
    await publish('track-ben', names, { of: first });
    expect(await generation()).toBe(before);
  });

  test("are never an add-on's", async () => {
    const names = { title: 'Cat Main', artist: 'Cat', genre: 'POP' };
    const main = await publish('track-cat', names);
    await setAddOnPolicy(main.trackId, 'open');
    const addOn = await publish('track-cat-guest', { title: 'Cat Another', artist: 'Guest' }, { addOnOf: main });
    await publish('track-cat-guest', { title: 'Cat Another 2', artist: 'Guest' }, { of: addOn, addOnOf: main });
    expect(await namesOf(main.trackId)).toEqual(names);
  });

  test('stay when the draft changed before the revision was written', async () => {
    const names = { title: 'Dan Kept', artist: 'Dan', genre: 'POP' };
    const first = await publish('track-dan', names);
    const draft = await steps.readyDraft('track-dan', {
      config: { track: { title: 'Dan Lost', artist: 'Dan' } },
      distributionId: first.distributionId,
    });
    // The manifest is stored right before the write, so the draft moves on between the checks and the batch.
    const bucket = env.ARTIFACTS!;
    const put = bucket.put.bind(bucket);
    const raced = new Proxy(bucket, {
      get(target, property) {
        if (property !== 'put') return Reflect.get(target, property).bind?.(target) ?? Reflect.get(target, property);
        return async (...args: Parameters<R2Bucket['put']>) => {
          await env.DB.prepare('update drafts set generation = generation + 1 where id = ?').bind(draft.id).run();
          return put(...args);
        };
      },
    });
    const refused = await createTestRegistry({ ...env, ARTIFACTS: raced }).request(`/v0/drafts/${draft.id}/publish`, {
      method: 'POST',
      as: 'track-dan',
      key: steps.key(),
      headers: { 'if-match': `"${draft.generation}"` },
      json: { visibility: 'public' },
    });
    expect((await json(refused)).code).toBe('generation-mismatch');
    expect(await namesOf(first.trackId)).toEqual(names);
  });

  test('stay while the revision with the new ones is private, and follow it once it is not', async () => {
    const first = await publish('track-eve', { title: 'Eve Known', artist: 'Eve' });
    const next = { title: 'Eve Secret', artist: 'Eve', genre: 'POP' };
    const second = await publish('track-eve', next, { of: first, visibility: 'private' });
    expect(await namesOf(first.trackId)).toMatchObject({ title: 'Eve Known' });
    const show = (id: string, visibility: string) =>
      send(`/v0/releases/${id}/visibility`, { method: 'PUT', as: 'track-eve', json: { visibility } });
    // An earlier revision says nothing about the Track any more.
    await show(first.id, 'private');
    await show(first.id, 'public');
    expect(await namesOf(first.trackId)).toMatchObject({ title: 'Eve Known' });
    await show(second.id, 'unlisted');
    expect(await namesOf(first.trackId)).toEqual(next);
    await show(second.id, 'public');
    await processOutbox({ env, now: registry.scanRunner.now });
    expect(await found('eve secret')).toEqual([first.trackId]);
    expect(await catalogsSaying('Eve Known')).toEqual([]);
  });

  test('follow a private revision while nothing of the Track is anything else', async () => {
    const first = await publish('track-fay', { title: 'Fay Draft', artist: 'Fay' }, { visibility: 'private' });
    await publish('track-fay', { title: 'Fay Done', artist: 'Fay' }, { of: first, visibility: 'private' });
    expect(await namesOf(first.trackId)).toMatchObject({ title: 'Fay Done' });
  });
});
