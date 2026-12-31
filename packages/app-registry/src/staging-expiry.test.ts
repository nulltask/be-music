import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vite-plus/test';
import { discardStaleStaging, STAGING_GRACE_MS } from './drafts/expiry.ts';
import { DEFAULT_TERMS_VERSION } from './drafts/rights-model.ts';
import type { Env } from './env.ts';
import { sweepAndDispatch } from './jobs/dispatch.ts';
import { draftSteps, WEB_ONLY } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';

const HOUR = 60 * 60 * 1000;
const MAIN = 'wait-main';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;
/** The published main BMS the add-ons are of. */
let base: { releaseId: string; trackId: string };

const run = (sql: string, ...params: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...params)
    .run();
const stateOf = async (draftId: string) =>
  (await env.DB.prepare('select state from drafts where id = ?').bind(draftId).first<{ state: string }>())!.state;
const configure = (draftId: string, path: string, value: unknown) =>
  run(
    `update drafts set config_json = json_set(config_json, ?2, json(?3)) where id = ?1`,
    draftId,
    path,
    JSON.stringify(value),
  );
const setIntake = async (paused: boolean) =>
  expect((await registry.request('/v0/admin/intake', { method: 'PUT', as: 'mod', json: { paused } })).status).toBe(200);

/** Runs the hourly cleanup for `days`, as the Cron does, and moves the clock on. */
async function pass(days: number) {
  for (let hour = 0; hour < days * 24; hour += 1) await discardStaleStaging(env, (registry.state.clock += HOUR));
}

/** Expects that the author has the whole grace from now: the draft is kept for most of it, and then discarded. */
async function expectAuthorsTurn(draftId: string) {
  const state = await stateOf(draftId);
  await pass(STAGING_GRACE_MS / (24 * HOUR) - 1);
  expect(await stateOf(draftId)).toBe(state);
  await pass(2);
  expect(await stateOf(draftId)).toBe('DRAFT');
}

async function publish(as: string, draft: { id: string; generation: number }) {
  const published = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility: 'public' },
  });
  expect(published.status).toBe(201);
  return (await steps.json(published)).id as string;
}

/** A prepared registration of `as`, sent to be published by itself. */
async function sentRegistration(as: string, addOnReleaseId: string | null = null) {
  const draft = await steps.readyDraft(as);
  await run('update drafts set add_on_release_id = ? where id = ?', addOnReleaseId, draft.id);
  await configure(draft.id, '$.releaseVisibility', 'public');
  await configure(draft.id, '$.publication', { accountSub: as, generation: draft.generation });
  return draft;
}

const pagePost = (path: string, data: Record<string, string>) =>
  registry.request(path, { method: 'POST', as: MAIN, body: new URLSearchParams(data), redirect: 'manual' });
const review = (draft: { id: string; generation: number }, decision: 'approved' | 'rejected') =>
  pagePost(`/tracks/${base.trackId}/add-ons/${draft.id}/review`, { generation: String(draft.generation), decision });
const setPolicy = async (policy: string) =>
  expect((await pagePost(`/tracks/${base.trackId}/add-on-policy`, { policy })).status).toBe(303);

beforeAll(async () => {
  const bindings = await startTestBindings();
  env = { ...bindings.env, MODERATOR_SUBS: 'mod' };
  dispose = bindings.dispose;
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
  const releaseId = await publish(MAIN, await steps.readyDraft(MAIN));
  const row = await env.DB.prepare(
    'select d.track_id from releases r join distributions d on d.id = r.distribution_id where r.id = ?',
  )
    .bind(releaseId)
    .first<{ track_id: string }>();
  base = { releaseId, trackId: row!.track_id };
}, 60_000);

afterAll(() => dispose());

describe('an add-on waiting for approval', () => {
  beforeEach(() => setPolicy('approval'));

  test('is kept until the decision, and published once approved', async () => {
    const draft = await sentRegistration('wait-ada', base.releaseId);
    await pass(8);
    expect(await stateOf(draft.id)).toBe('READY');
    expect((await review(draft, 'approved')).status).toBe(303);
    await sweepAndDispatch(env, registry.scanRunner);
    expect(await stateOf(draft.id)).toBe('PUBLISHED');
  });

  test('leaves its author the whole grace from the rejection', async () => {
    const draft = await sentRegistration('wait-bea', base.releaseId);
    await pass(8);
    expect((await review(draft, 'rejected')).status).toBe(303);
    await expectAuthorsTurn(draft.id);
  });

  test('leaves its author the whole grace once the track is closed to add-ons, which does not touch the draft', async () => {
    const draft = await sentRegistration('wait-cal', base.releaseId);
    await pass(8);
    await setPolicy('closed');
    await expectAuthorsTurn(draft.id);
  });

  test('is kept while a moderator holds its main BMS', async () => {
    await setPolicy('open');
    const draft = await sentRegistration('wait-dan', base.releaseId);
    await run('update releases set held_at = 1 where id = ?', base.releaseId);
    await pass(8);
    await run('update releases set held_at = null where id = ?', base.releaseId);
    expect(await stateOf(draft.id)).toBe('READY');
    await sweepAndDispatch(env, registry.scanRunner);
    expect(await stateOf(draft.id)).toBe('PUBLISHED');
  });

  test('waits for nobody when its author reviews it', async () => {
    const draft = await sentRegistration(MAIN, base.releaseId);
    await expectAuthorsTurn(draft.id);
  });
});

test('a registration about to be published by itself is kept', async () => {
  const draft = await sentRegistration('wait-eve');
  await run('update drafts set updated_at = 0 where id = ?', draft.id);
  await pass(0.5);
  await sweepAndDispatch(env, registry.scanRunner);
  expect(await stateOf(draft.id)).toBe('PUBLISHED');
});

test("a team member's registration is kept for an owner or admin to publish, and an owner's own is not", async () => {
  const team = await steps.json(
    await registry.request('/v0/teams', {
      method: 'POST',
      as: 'wait-owner',
      key: steps.key(),
      json: { slug: 'wait-team', displayName: 'Wait' },
    }),
  );
  await registry.artistOf('wait-editor');
  await run(
    `insert into team_members (team_id, account_sub, role, joined_at) values (?, 'wait-editor', 'editor', 1)`,
    team.id,
  );
  const sent = await steps.readyDraft('wait-editor', { publisherId: team.id });
  const own = await steps.readyDraft('wait-owner', { publisherId: team.id });
  for (const { id } of [sent, own]) await configure(id, '$.releaseVisibility', 'public');
  await pass(8);
  expect(await stateOf(own.id)).toBe('DRAFT');
  expect(await stateOf(sent.id)).toBe('READY');
  await publish('wait-owner', sent);
});

describe('while the intake is paused', () => {
  test('a registration in the queue is kept, and prepared once the intake is open', async () => {
    const queued = await steps.scannedDraft('wait-fay');
    const declared = await registry.request(`/v0/drafts/${queued.id}/rights-declarations`, {
      method: 'POST',
      as: 'wait-fay',
      key: steps.key(),
      json: { role: 'author', uses: WEB_ONLY, termsVersion: DEFAULT_TERMS_VERSION },
    });
    expect(declared.status).toBe(201);
    await configure(queued.id, '$.releaseVisibility', 'unlisted');
    await setIntake(true);
    await pass(8);
    expect(await stateOf(queued.id)).toBe('SCANNED');
    await setIntake(false);
    await sweepAndDispatch(env, registry.scanRunner);
    expect(await stateOf(queued.id)).toBe('READY');
  });

  test('a draft whose next step it refuses is kept, and has the whole grace once the intake is open', async () => {
    const failed = await steps.scannedDraft('wait-gil');
    await run(`update drafts set state = 'FAILED' where id = ?`, failed.id);
    // Publishing goes on, so its author could have published this one.
    const ready = await steps.readyDraft('wait-gil');
    await setIntake(true);
    await pass(8);
    expect(await stateOf(ready.id)).toBe('DRAFT');
    expect(await stateOf(failed.id)).toBe('FAILED');
    await setIntake(false);
    await expectAuthorsTurn(failed.id);
  });
});

test('a registration that asks for undeclared rights waits for its author', async () => {
  const draft = await steps.scannedDraft('wait-hal');
  await configure(draft.id, '$.releaseVisibility', 'unlisted');
  await expectAuthorsTurn(draft.id);
});
