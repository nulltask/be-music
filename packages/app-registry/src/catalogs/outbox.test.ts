import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from '../env.ts';
import { draftSteps } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';
import { OUTBOX_EVENTS } from './events.ts';
import { MAX_OUTBOX_ATTEMPTS, processOutbox } from './outbox.ts';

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

/** The track of a public Release published now, and the Release. */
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
  const trackId = await env.DB.prepare('select track_id from distributions where id = ?')
    .bind(distributionId)
    .first<string>('track_id');
  return { id, trackId: trackId! };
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
    for (const [type, scope] of Object.entries(OUTBOX_EVENTS)) {
      const before = await generations();
      await put(`event-${type}`, type, scope === 'package' ? { packageId } : { releaseId: release.id });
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
      ).toBe(scope === 'release');
    }
  });

  test.each([
    ['an event of a type it does not know', 'release.unheard-of', { releaseId: 'any' }],
    ['an event that names no Release', 'release.published', {}],
    ['an event that names no Package', 'package.published', {}],
  ])('keeps %s, and sets it aside after the last attempt', async (id, type, payload) => {
    await put(id, type, payload);
    let now = Date.now();
    expect(await processOutbox(ctx(now))).toBe(0);
    expect(await statusOf(id)).toEqual({ status: 'pending', attempts: 1 });
    for (let attempt = 2; attempt <= MAX_OUTBOX_ATTEMPTS; attempt += 1) await processOutbox(ctx((now += 86_400_000)));
    expect(await statusOf(id)).toEqual({ status: 'failed', attempts: MAX_OUTBOX_ATTEMPTS });
  });
});
