import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { DEFAULT_TERMS_VERSION } from './drafts/rights-model.ts';
import type { Env } from './env.ts';
import { runnerOf, sweepAndDispatch } from './jobs/dispatch.ts';
import { sweepJobs } from './jobs/runner.ts';
import { queueWaitingRegistrations } from './prepare/auto.ts';
import { DEFAULT_PREPARE_SLOTS, prepareSlotsOf } from './prepare/slots.ts';
import { draftSteps, WEB_ONLY } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';

describe('prepareSlotsOf', () => {
  test('reads positive integers and falls back to the defaults', () => {
    expect(prepareSlotsOf({})).toEqual(DEFAULT_PREPARE_SLOTS);
    expect(prepareSlotsOf({ PREPARES_IN_TOTAL: ' 8 ', PREPARES_PER_PUBLISHER: '3' })).toEqual({
      total: 8,
      perPublisher: 3,
    });
    for (const value of ['0', '-1', '1.5', 'two', '']) {
      expect(prepareSlotsOf({ PREPARES_IN_TOTAL: value, PREPARES_PER_PUBLISHER: value })).toEqual(
        DEFAULT_PREPARE_SLOTS,
      );
    }
  });

  test('gives a Publisher no more slots than there are in all', () => {
    expect(prepareSlotsOf({ PREPARES_IN_TOTAL: '1', PREPARES_PER_PUBLISHER: '3' })).toEqual({
      total: 1,
      perPublisher: 1,
    });
  });
});

describe('waiting registrations', () => {
  let env: Env;
  let dispose: () => Promise<void>;
  let registry: ReturnType<typeof createTestRegistry>;
  let steps: ReturnType<typeof draftSteps>;
  beforeAll(async () => {
    const started = await startTestBindings();
    dispose = started.dispose;
    // Two slots in all, both of which one Publisher may take: only the order keeps one batch from taking both.
    env = { ...started.env, PREPARES_IN_TOTAL: '2', PREPARES_PER_PUBLISHER: '2' };
    registry = createTestRegistry(env);
    steps = draftSteps(registry);
  }, 60_000);
  afterAll(() => dispose());

  /** A scanned draft of `as` whose registration was sent: rights declared and a visibility chosen. */
  async function waitingRegistration(as: string) {
    const draft = await steps.scannedDraft(as);
    await registry.request(`/v0/drafts/${draft.id}/rights-declarations`, {
      method: 'POST',
      as,
      key: steps.key(),
      json: { role: 'author', uses: WEB_ONLY, termsVersion: DEFAULT_TERMS_VERSION },
    });
    await env.DB.prepare(
      `update drafts set config_json = json_set(config_json, '$.releaseVisibility', 'unlisted') where id = ?`,
    )
      .bind(draft.id)
      .run();
    return draft.id as string;
  }

  const stateOf = async (id: string) =>
    (await env.DB.prepare('select state from drafts where id = ?').bind(id).first<{ state: string }>())!.state;

  test('go round the Publishers, within the slots in all, and each that ends lets the next start', async () => {
    const batch = [];
    for (let n = 0; n < 3; n += 1) batch.push(await waitingRegistration('slot-ann'));
    const other = await waitingRegistration('slot-ben');
    for (const id of [...batch, other]) expect(await stateOf(id)).toBe('SCANNED');

    const runner = runnerOf(env, registry.scanRunner);
    // The batch came first, but the other Publisher gets the second slot.
    expect(await queueWaitingRegistrations(runner, 10)).toHaveLength(2);
    expect(await stateOf(batch[0]!)).toBe('PREPARING');
    expect(await stateOf(other)).toBe('PREPARING');
    expect(await stateOf(batch[1]!)).toBe('SCANNED');
    // Every slot is taken.
    expect(await queueWaitingRegistrations(runner, 10)).toEqual([]);

    // The sweep runs what is queued, and each preparation that ends gives its slot to the next registration.
    await sweepAndDispatch(env, registry.scanRunner);
    for (const id of [...batch, other]) expect(['READY', 'PUBLISHED']).toContain(await stateOf(id));
  });
  test('a preparation put off holds no slot, and comes back only into a free one', async () => {
    const first = await waitingRegistration('slot-cy');
    const second = await waitingRegistration('slot-cy');
    const other = await waitingRegistration('slot-dee');
    const runner = runnerOf(env, registry.scanRunner);
    expect(await queueWaitingRegistrations(runner, 10)).toHaveLength(2);
    expect(await stateOf(first)).toBe('PREPARING');
    expect(await stateOf(other)).toBe('PREPARING');
    // The first stopped for a passing reason and waits an hour: its slot goes to the next registration.
    const retryAt = registry.state.clock + 3_600_000;
    await env.DB.prepare(`update jobs set retry_at = ?, deferrals = 1 where draft_id = ? and kind = 'prepare'`)
      .bind(retryAt, first)
      .run();
    expect(await queueWaitingRegistrations(runner, 10)).toHaveLength(1);
    expect(await stateOf(second)).toBe('PREPARING');
    // Its time comes while both slots are taken: it waits on for one.
    registry.state.clock = retryAt;
    await sweepJobs(runner, 10);
    const deferred = () =>
      env.DB.prepare(`select retry_at from jobs where draft_id = ? and kind = 'prepare'`)
        .bind(first)
        .first<{ retry_at: number | null }>();
    expect((await deferred())!.retry_at).toBe(retryAt);
    // Once the others are prepared, it comes back and is prepared too.
    await sweepAndDispatch(env, registry.scanRunner);
    await sweepAndDispatch(env, registry.scanRunner);
    expect((await deferred())!.retry_at).toBeNull();
    for (const id of [first, second, other]) expect(['READY', 'PUBLISHED']).toContain(await stateOf(id));
  });
});
