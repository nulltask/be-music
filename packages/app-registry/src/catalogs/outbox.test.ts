import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from '../env.ts';
import { draftSteps } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';
import { OUTBOX_EVENTS } from './events.ts';
import { CATALOG_BUILDS, MAX_OUTBOX_ATTEMPTS, processOutbox } from './outbox.ts';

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

/** The track and Publisher of a public Release published now, and the Release. */
async function published(as: string) {
  const draft = await steps.readyDraft(as);
  const response = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility: 'public' },
  });
  if (response.status !== 201) throw new Error(`publish: ${response.status} ${await response.text()}`);
  await registry.runBackground();
  const { id, distributionId } = (await response.json()) as { id: string; distributionId: string };
  const row = await env.DB.prepare('select track_id, publisher_id from distributions where id = ?')
    .bind(distributionId)
    .first<{ track_id: string; publisher_id: string }>();
  return { id, trackId: row!.track_id, publisherId: row!.publisher_id };
}

describe('the outbox', () => {
  const ctx = (now: number) => ({ env, now: () => now });
  const put = (id: string, type: string, payload: object) =>
    env.DB.prepare(
      `insert into outbox (id, event_type, payload_json, status, attempts, next_attempt_at, created_at)
       values (?, ?, ?, 'pending', 0, 0, 0)`,
    )
      .bind(id, type, JSON.stringify(payload))
      .run();
  const statusOf = (id: string) =>
    env.DB.prepare('select status, attempts from outbox where id = ?')
      .bind(id)
      .first<{ status: string; attempts: number }>();

  test('has the catalogs each event names built again', async () => {
    const release = await published('outbox-ann');
    const generations = async () =>
      Object.fromEntries(
        (
          await env.DB.prepare('select target_kind, target_id, generation from catalog_generations').all<{
            target_kind: string;
            target_id: string;
            generation: number;
          }>()
        ).results.map((row) => [`${row.target_kind}:${row.target_id}`, row.generation]),
      );
    const track = `track:${release.trackId}`;
    const packageId = '01900000-0000-7000-8000-000000000001';
    const subjects = {
      release: { releaseId: release.id },
      'native-release': { releaseId: release.id },
      package: { packageId },
      publisher: { publisherId: release.publisherId },
      track: { trackId: release.trackId },
      'track-transfer': {
        trackId: release.trackId,
        fromPublisherId: release.publisherId,
        toPublisherId: release.publisherId,
      },
    };
    for (const [type, scope] of Object.entries(OUTBOX_EVENTS)) {
      const before = await generations();
      await put(`event-${type}`, type, subjects[scope]);
      expect(await processOutbox(ctx(Date.now())), type).toBe(1);
      const after = await generations();
      const advanced = Object.keys(after).filter((target) => after[target] !== before[target]);
      if (scope === 'package') {
        expect(new Set(advanced), type).toEqual(new Set([`package:${packageId}`, `bemuse-package:${packageId}`]));
        continue;
      }
      expect(advanced, type).toContain(track);
      expect(
        advanced.some((target) => target.startsWith('bemuse')),
        type,
      ).toBe(scope === 'release' || scope === 'track-transfer');
    }
  });

  test('advances every catalog that names a Publisher, however many, and builds only the first of them', async () => {
    const publisherId = await registry.artistOf('outbox-prolific');
    const ids = Array.from({ length: CATALOG_BUILDS + 5 }, (_, index) => {
      const suffix = String(index).padStart(12, '0');
      return { track: `01900000-0000-7000-8001-${suffix}`, distribution: `01900000-0000-7000-8002-${suffix}` };
    });
    await env.DB.batch(
      ids.flatMap(({ track, distribution }) => [
        env.DB.prepare(
          `insert into tracks (id, publisher_id, title, artist, search_text, created_at) values (?, ?, 'T', 'A', 't', 0)`,
        ).bind(track, publisherId),
        env.DB.prepare(
          'insert into distributions (id, track_id, publisher_id, next_revision, created_at) values (?, ?, ?, 1, 0)',
        ).bind(distribution, track, publisherId),
        env.DB.prepare(
          `insert into catalog_generations (target_kind, target_id, generation, snapshot_key, updated_at)
           values ('track', ?, 1, 'before', 0)`,
        ).bind(track),
      ]),
    );
    expect((await registry.request(`/v0/catalogs/artist/${publisherId}`)).status).toBe(200);
    await put('event-prolific', 'publisher.renamed', { publisherId });
    expect(await processOutbox(ctx(Date.now()))).toBe(1);
    const rows = await env.DB.prepare(
      `select target_kind as kind, generation, snapshot_key as snapshotKey from catalog_generations
       where target_id = ?1 or target_id in (select id from tracks where publisher_id = ?1)`,
    )
      .bind(publisherId)
      .all<{ kind: string; generation: number; snapshotKey: string | null }>();
    expect(rows.results).toHaveLength(ids.length + 1);
    expect(rows.results.every(({ generation }) => generation === 2)).toBe(true);
    const built = rows.results.filter(({ snapshotKey }) => snapshotKey !== null);
    expect(built).toHaveLength(CATALOG_BUILDS);
    expect(built.map(({ kind }) => kind)).toContain('artist');
    expect(built.map(({ snapshotKey }) => snapshotKey)).not.toContain('before');
    // The rest are built when they are next read.
    expect((await registry.request(`/v0/catalogs/track/${ids.at(-1)!.track}`)).status).toBe(200);
  });

  test.each([
    ['an event of a type it does not know', 'release.unheard-of', { releaseId: 'any' }],
    ['an event that names no Release', 'release.published', {}],
    ['an event that names no Package', 'package.published', {}],
    ['an event that names no Publisher', 'publisher.renamed', {}],
    ['an event that names no Track', 'track.renamed', {}],
  ])('keeps %s, and sets it aside after the last attempt', async (id, type, payload) => {
    await put(id, type, payload);
    let now = Date.now();
    expect(await processOutbox(ctx(now))).toBe(0);
    expect(await statusOf(id)).toEqual({ status: 'pending', attempts: 1 });
    for (let attempt = 2; attempt <= MAX_OUTBOX_ATTEMPTS; attempt += 1) await processOutbox(ctx((now += 86_400_000)));
    expect(await statusOf(id)).toEqual({ status: 'failed', attempts: MAX_OUTBOX_ATTEMPTS });
  });
});
