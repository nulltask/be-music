import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { discardStaleStaging } from './drafts/expiry.ts';
import { DEFAULT_TERMS_VERSION } from './drafts/rights-model.ts';
import type { Env } from './env.ts';
import { sweepAndDispatch } from './jobs/dispatch.ts';
import { publishWaitingRegistrations } from './releases/automatic.ts';
import { draftSteps, RIGHTS_REPORT } from './test-support/drafts.ts';
import { createTestRegistry, ORIGIN, startTestBindings } from './test-support/support.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const MODERATOR = 'held-moderator';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

beforeAll(async () => {
  const bindings = await startTestBindings();
  env = { ...bindings.env, MODERATOR_SUBS: MODERATOR };
  dispose = bindings.dispose;
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);

afterAll(async () => dispose());

const json = async (response: Response) => (await response.json()) as Record<string, any>;

/** A song whose chart file no other test has; `sound` is what its only sound holds. */
const song = (title: string, sound = 'RIFF') => ({
  'song/a.bms': `#TITLE ${title}\n#ARTIST Ann\n#WAV01 kick.wav\n#00111:01\n#00118:01`,
  'song/kick.wav': sound,
});

const publish = (as: string, draft: { id: string; generation: number }, visibility = 'public') =>
  registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility },
  });

/** Publishes `files` as a new Release of `as`, or as the next one of `distributionId`. */
async function released(as: string, files: Record<string, string>, distributionId?: string, visibility = 'public') {
  const draft = await steps.readyDraft(as, { files, ...(distributionId === undefined ? {} : { distributionId }) });
  const response = await publish(as, draft, visibility);
  expect(response.status).toBe(201);
  return json(response);
}

/** Files a report and holds the Release over it; returns the report's ID. */
async function hold(releaseId: string): Promise<string> {
  const filed = await registry.request('/v0/reports', {
    method: 'POST',
    as: 'held-reporter',
    key: steps.key(),
    json: { releaseId, category: 'rights', details: 'This is my chart.', ...RIGHTS_REPORT },
  });
  expect(filed.status).toBe(201);
  const { id } = await json(filed);
  await decide(id, 'hold');
  return id;
}

async function decide(reportId: string, decision: 'hold' | 'dismiss' | 'takedown') {
  const decided = await registry.request(`/v0/admin/reports/${reportId}/decision`, {
    method: 'POST',
    as: MODERATOR,
    json: { decision },
  });
  expect(decided.status).toBe(200);
}

const setVisibility = (as: string, releaseId: string, visibility: string) =>
  registry.request(`/v0/releases/${releaseId}/visibility`, { method: 'PUT', as, json: { visibility } });

async function expectHeld(response: Response) {
  const text = await response.text();
  expect([response.status, JSON.parse(text).code]).toEqual([409, 'release-held']);
  for (const told of [...Object.values(RIGHTS_REPORT), 'held-reporter', 'This is my chart.']) {
    expect(text).not.toContain(told);
  }
}

describe('while a moderator holds a Release over a report', () => {
  test('its Distribution takes no new revision, even once its author takes it down', async () => {
    const as = 'held-ann';
    const release = await released(as, song('Held Revision'));
    const { distributionId } = release;
    const update = await steps.readyDraft(as, { files: song('Held Revision, corrected'), distributionId });
    const report = await hold(release.id);
    await expectHeld(await publish(as, update));
    await registry.request(`/v0/releases/${release.id}/yank`, { method: 'POST', as, json: {} });
    await expectHeld(await publish(as, update));

    await decide(report, 'dismiss');
    expect((await publish(as, update)).status).toBe(201);
  });

  test('nobody publishes its chart file, and everything else goes on being published', async () => {
    const files = song('Held Chart', 'RIFF held chart');
    const report = await hold((await released('held-bob', files)).id);
    const copies = {
      'held-bob': await steps.readyDraft('held-bob', { files }),
      'held-cid': await steps.readyDraft('held-cid', {
        files: { ...song('Another Chart'), 'song/b.bms': files['song/a.bms'] },
      }),
    };
    await expectHeld(await publish('held-bob', copies['held-bob']));
    await expectHeld(await publish('held-cid', copies['held-cid'], 'private'));
    // The same sound is not the same chart.
    await released('held-bob', song('Free Chart', 'RIFF held chart'));

    // What a moderator took down needs a review to come back, which is not built: today its files may be sent again.
    await decide(report, 'takedown');
    expect((await publish('held-cid', copies['held-cid'])).status).toBe(201);
  });

  test('an earlier revision with its chart file reaches nobody new', async () => {
    const as = 'held-dee';
    const files = song('Held Earlier');
    const earlier = await released(as, files, undefined, 'unlisted');
    const report = await hold((await released(as, files, earlier.distributionId)).id);
    await expectHeld(await setVisibility(as, earlier.id, 'public'));
    // What its page sends along for a public release stays as it was, too.
    const { draft_id: draftId } = (await env.DB.prepare('select draft_id from releases where id = ?')
      .bind(earlier.id)
      .first<{ draft_id: string }>())!;
    const options = () =>
      env.DB.prepare(
        `select r.visibility, t.add_on_policy, (select count(*) from release_package_grants g where g.release_id = r.id) as grants
       from releases r join distributions d on d.id = r.distribution_id join tracks t on t.id = d.track_id where r.id = ?`,
      )
        .bind(earlier.id)
        .first();
    const before = await options();
    expect(before).toMatchObject({ visibility: 'unlisted', grants: 0 });
    const policy = before!['add_on_policy'] === 'open' ? 'closed' : 'open';
    const sent = await registry.request(`/drafts/${draftId}/visibility`, {
      method: 'POST',
      as,
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN },
      body: new URLSearchParams({
        releaseId: earlier.id,
        visibility: 'public',
        editPublicSettings: 'yes',
        publicPackageAllowed: 'yes',
        addOnPolicy: policy,
      }).toString(),
    });
    expect(sent.status).toBe(409);
    expect(await options()).toEqual(before);
    expect((await setVisibility(as, earlier.id, 'private')).status).toBe(200);
    await expectHeld(await setVisibility(as, earlier.id, 'unlisted'));
    await decide(report, 'dismiss');
    expect((await setVisibility(as, earlier.id, 'public')).status).toBe(200);
  });

  test('a hold made while a draft is being published stops it', async () => {
    const files = song('Held Meanwhile');
    const release = await released('held-eve', files);
    const draft = await steps.readyDraft('held-fay', { files });
    const bucket = env.ARTIFACTS!;
    // The manifest is stored last before the write.
    const ARTIFACTS = new Proxy(bucket, {
      get(target, name) {
        const value = Reflect.get(target, name) as unknown;
        if (typeof value !== 'function') return value;
        return async (...input: unknown[]) => {
          if (name === 'put') await hold(release.id);
          return Reflect.apply(value, target, input);
        };
      },
    });
    const published = await registry.app.request(
      `${ORIGIN}/v0/drafts/${draft.id}/publish`,
      {
        method: 'POST',
        headers: {
          'x-test-sub': 'held-fay',
          'content-type': 'application/json',
          origin: ORIGIN,
          'idempotency-key': steps.key(),
          'if-match': `"${draft.generation}"`,
        },
        body: JSON.stringify({ visibility: 'public' }),
      },
      { ...env, ARTIFACTS },
    );
    await expectHeld(published);
    const tracks = env.DB.prepare(`select count(*) as count from tracks where title = 'Held Meanwhile'`);
    expect(await tracks.first('count')).toBe(1);
  });
});

describe('a report no moderator has held the Release over', () => {
  test('leaves the Release served and its chart file free to be published', async () => {
    const files = song('Only Reported');
    const release = await released('held-oda', files);
    const copy = await steps.readyDraft('held-pam', { files });
    const filed = await registry.request('/v0/reports', {
      method: 'POST',
      as: 'held-reporter',
      key: steps.key(),
      json: { releaseId: release.id, category: 'rights', details: 'This is my chart.', ...RIGHTS_REPORT },
    });
    expect(filed.status).toBe(201);
    expect((await registry.request(new URL(release.manifestURL).pathname)).status).toBe(200);
    expect((await publish('held-pam', copy)).status).toBe(201);
  });
});

describe('a registration sent to be published while a Release is held', () => {
  /** Sends the registration of a scanned draft as its page does, and lets its preparation end. */
  async function send(as: string, files: Record<string, string>) {
    const draft = await steps.scannedDraft(as, { files });
    await submit(as, draft);
    await registry.runBackground();
    return draft;
  }

  async function submit(as: string, draft: { id: string; generation: number }) {
    const form = new URLSearchParams({
      generation: String(draft.generation),
      intent: 'process',
      role: 'author',
      uses: 'webPlayback',
      termsVersion: DEFAULT_TERMS_VERSION,
      releaseVisibility: 'public',
    });
    const sent = await registry.request(`/drafts/${draft.id}/settings`, {
      method: 'POST',
      as,
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN },
      body: form.toString(),
    });
    expect(sent.status).toBe(303);
  }

  const view = async (as: string, id: string) => json(await registry.request(`/v0/drafts/${id}`, { as }));
  const pageOf = async (as: string, id: string) => (await registry.request(`/drafts/${id}`, { as })).text();
  const sweep = () => sweepAndDispatch(env, registry.scanRunner);

  test('waits for as long as it takes, says why, and is published once the report is dismissed', async () => {
    const files = song('Waits For Dismissal');
    const report = await hold((await released('held-gus', files)).id);
    const draft = await send('held-hal', files);
    const page = await pageOf('held-hal', draft.id);
    expect(page).toContain('A moderator is reviewing a report');
    expect(page).not.toContain('http-equiv="refresh"');
    const list = await (await registry.request('/studio/tracks', { as: 'held-hal' })).text();
    expect(list).toMatch(new RegExp(`href="/drafts/${draft.id}"[^]*?Under review`));

    for (let week = 0; week < 3; week += 1) {
      registry.state.clock += 6 * DAY_MS;
      await sweep();
      await discardStaleStaging(env, registry.state.clock);
      expect((await view('held-hal', draft.id)).state).toBe('READY');
    }

    await decide(report, 'dismiss');
    await sweep();
    expect((await view('held-hal', draft.id)).state).toBe('PUBLISHED');
  });

  test('is not published by itself after a takedown, and can be sent again', async () => {
    const files = song('Waits For Takedown');
    const report = await hold((await released('held-ida', files)).id);
    const draft = await send('held-jon', files);
    await decide(report, 'takedown');
    await sweep();
    await sweep();
    const waiting = await view('held-jon', draft.id);
    expect(waiting.state).toBe('READY');
    expect(await pageOf('held-jon', draft.id)).toContain('was taken down, so this registration was not published');

    await submit('held-jon', { id: draft.id, generation: waiting.generation });
    expect((await view('held-jon', draft.id)).state).toBe('PUBLISHED');
  });

  test('waits as well when it was prepared before it was sent', async () => {
    const files = song('Prepared Before');
    const report = await hold((await released('held-kim', files)).id);
    const draft = await steps.readyDraft('held-leo', { files, config: { track: { title: 'Prepared Before' } } });
    const { generation } = await view('held-leo', draft.id);
    await submit('held-leo', { id: draft.id, generation });
    await registry.runBackground();
    expect(await pageOf('held-leo', draft.id)).toContain('A moderator is reviewing a report');
    await decide(report, 'dismiss');
    await sweep();
    expect((await view('held-leo', draft.id)).state).toBe('PUBLISHED');
  });

  test('does not keep the sweep from the others', async () => {
    const [first, second] = [song('Waits First'), song('Waits Second')];
    await hold((await released('held-max', first)).id);
    const report = await hold((await released('held-max', second)).id);
    const waiting = await send('held-nia', first);
    const free = await send('held-nia', second);
    await decide(report, 'dismiss');
    await publishWaitingRegistrations(registry.scanRunner, 1);
    expect((await view('held-nia', waiting.id)).state).toBe('READY');
    expect((await view('held-nia', free.id)).state).toBe('PUBLISHED');
  });
});
