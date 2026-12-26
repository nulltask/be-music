import { zipSync, type Zippable } from 'fflate';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { claimProofPrefix } from './drafts/claim-proof.ts';
import { UPLOAD_BUNDLE_LIMITS } from './drafts/upload-bundles.ts';
import { UPLOAD_CLAIM_LIMITS } from './drafts/upload-claims.ts';
import { UPLOAD_LIMITS, UPLOAD_PART_BYTES } from './drafts/uploads.ts';
import type { Env } from './env.ts';
import { blobKey } from './storage/blob-key.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';
import { sha256HexOfBytes } from '@be-music/shared-utils/hash';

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
const key = () => `key-${(keyCounter += 1)}`;

async function newDraft(as: string, publisherId?: string) {
  const owner = publisherId ?? (await registry.artistOf(as));
  const response = await registry.request('/v0/drafts', {
    method: 'POST',
    as,
    key: key(),
    json: { publisherId: owner },
  });
  expect(response.status).toBe(201);
  return json(response);
}

function startUpload(as: string, draftId: string, path: string, size: number) {
  return registry.request(`/v0/drafts/${draftId}/uploads`, { method: 'POST', as, key: key(), json: { path, size } });
}

function putPart(as: string, uploadId: string, number: number, bytes: Uint8Array<ArrayBuffer>, length = bytes.length) {
  return registry.request(`/v0/uploads/${uploadId}/parts/${number}`, {
    method: 'PUT',
    as,
    headers: { 'content-length': String(length), 'content-type': 'application/octet-stream' },
    body: bytes.slice(),
  });
}

function complete(as: string, uploadId: string) {
  return registry.request(`/v0/uploads/${uploadId}/complete`, { method: 'POST', as, key: key() });
}

async function uploadFile(as: string, draftId: string, path: string, bytes: Uint8Array<ArrayBuffer>) {
  const session = await json(await startUpload(as, draftId, path, bytes.length));
  expect((await putPart(as, session.id, 1, bytes)).status).toBe(200);
  expect((await complete(as, session.id)).status).toBe(200);
  return session.id as string;
}

function commit(as: string, draftId: string, generation: number, idempotencyKey = key()) {
  return registry.request(`/v0/drafts/${draftId}/inventory/commit`, {
    method: 'POST',
    as,
    key: idempotencyKey,
    headers: { 'if-match': `"${generation}"` },
  });
}

const readDraft = async (as: string, draftId: string) => json(await registry.request(`/v0/drafts/${draftId}`, { as }));

describe('drafts', () => {
  test('are created under a Publisher the actor may author for, and hidden from everyone else', async () => {
    const draft = await newDraft('amy');
    expect(draft).toMatchObject({
      state: 'DRAFT',
      generation: 1,
      config: {},
      latestJob: null,
      publisher: { kind: 'artist' },
    });
    const someoneElse = await registry.artistOf('ben');
    const refused = await registry.request('/v0/drafts', {
      method: 'POST',
      as: 'amy',
      key: key(),
      json: { publisherId: someoneElse },
    });
    expect(refused.status).toBe(403);
    expect((await registry.request(`/v0/drafts/${draft.id}`, { as: 'ben' })).status).toBe(404);
    const response = await registry.request(`/v0/drafts/${draft.id}`, { as: 'amy' });
    expect(response.headers.get('etag')).toBe('"1"');
  });

  test('let every member of a Team author under it, and nobody else', async () => {
    await registry.artistOf('cleo');
    const team = await json(
      await registry.request('/v0/teams', {
        method: 'POST',
        as: 'cleo',
        key: key(),
        json: { slug: 'team-cleo', displayName: 'Cleo' },
      }),
    );
    const draft = await newDraft('cleo', team.id);
    expect(draft.publisher).toMatchObject({ id: team.id, kind: 'team' });
    expect((await registry.request(`/v0/drafts/${draft.id}`, { as: 'stranger' })).status).toBe(404);
  });

  test('edit their settings against the generation in If-Match', async () => {
    const draft = await newDraft('dora');
    const patch = (ifMatch: string | undefined, body: unknown) =>
      registry.request(`/v0/drafts/${draft.id}`, {
        method: 'PATCH',
        as: 'dora',
        headers: ifMatch === undefined ? {} : { 'if-match': ifMatch },
        json: body,
      });
    const rights = { webPlayback: true, originalDownload: false, derivatives: false, bemuseDistribution: true };
    expect((await patch(undefined, { rights })).status).toBe(428);
    const updated = await patch('"1"', { track: { title: ' Song ' }, rights });
    expect(updated.status).toBe(200);
    expect(updated.headers.get('etag')).toBe('"2"');
    expect(await json(updated)).toMatchObject({ generation: 2, config: { track: { title: 'Song' }, rights } });
    const stale = await patch('"1"', { track: { title: 'Other' } });
    expect(stale.status).toBe(409);
    expect((await json(stale)).code).toBe('generation-mismatch');
    expect((await patch('"2"', { rights: { ...rights, extra: true } })).status).toBe(422);
    // A compressing proxy hands the client a weak ETag; it names the same generation.
    expect((await patch('W/"1"', { track: { title: 'Other' } })).status).toBe(409);
    const weak = await patch('W/"2"', { track: { title: 'Weak' } });
    expect(weak.status).toBe(200);
    expect(weak.headers.get('etag')).toBe('"3"');
    expect((await patch('w/"3"', { rights })).status).toBe(428);
    expect((await patch('3', { rights })).status).toBe(428);
  });
});

describe('uploads', () => {
  test('stream a file in fixed parts to R2 and resume from the parts already sent', async () => {
    const draft = await newDraft('eve');
    const size = UPLOAD_PART_BYTES + 3;
    const created = await startUpload('eve', draft.id, 'song/kick.wav', size);
    expect(created.status).toBe(201);
    const session = await json(created);
    expect(session).toMatchObject({ partSize: UPLOAD_PART_BYTES, partCount: 2, state: 'open', parts: [] });
    expect((await readDraft('eve', draft.id)).state).toBe('UPLOADING');
    const bytes = new Uint8Array(size).map((_, index) => index % 251);
    expect((await putPart('eve', session.id, 2, bytes.subarray(UPLOAD_PART_BYTES), 2)).status).toBe(422);
    expect((await putPart('eve', session.id, 3, new Uint8Array(1))).status).toBe(404);
    expect((await putPart('eve', session.id, 2, bytes.subarray(UPLOAD_PART_BYTES))).status).toBe(200);
    const early = await complete('eve', session.id);
    expect(early.status).toBe(409);
    expect((await json(early)).code).toBe('upload-incomplete');
    const resumed = await json(await registry.request(`/v0/uploads/${session.id}`, { as: 'eve' }));
    expect(resumed.parts).toEqual([{ partNumber: 2, size: 3 }]);
    await uploadFile('eve', draft.id, 'song/snare.wav', new Uint8Array([1, 2]));
    const listed = await json(await registry.request(`/v0/drafts/${draft.id}/uploads`, { as: 'eve' }));
    expect(listed.items.map((item: { path: string; parts: unknown[] }) => [item.path, item.parts])).toEqual([
      ['song/kick.wav', [{ partNumber: 2, size: 3 }]],
      ['song/snare.wav', [{ partNumber: 1, size: 2 }]],
    ]);
    expect((await putPart('eve', session.id, 1, bytes.subarray(0, UPLOAD_PART_BYTES))).status).toBe(200);
    const completed = await complete('eve', session.id);
    expect(await json(completed)).toMatchObject({ state: 'completed' });
    const object = await env.STAGING!.get(`drafts/${draft.id}/uploads/${session.id}`);
    expect(new Uint8Array(await object!.arrayBuffer())).toEqual(bytes);
    expect((await putPart('eve', session.id, 1, new Uint8Array(1))).status).toBe(409);
    expect((await registry.request(`/v0/uploads/${session.id}`, { as: 'ben' })).status).toBe(404);
  }, 30_000);

  test('complete on a retry after the database write failed with the file already put together', async () => {
    const draft = await newDraft('eve-retry');
    const session = await json(await startUpload('eve-retry', draft.id, 'song/kick.wav', 4));
    expect((await putPart('eve-retry', session.id, 1, new TextEncoder().encode('RIFF'))).status).toBe(200);
    const { DB } = env;
    let failures = 1;
    env.DB = new Proxy(DB, {
      get(target, name) {
        if (name === 'batch') {
          return async (statements: D1PreparedStatement[]) => {
            if (failures === 0) return target.batch(statements);
            failures -= 1;
            throw new Error('D1_ERROR: Network connection lost.');
          };
        }
        const value: unknown = Reflect.get(target, name);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    try {
      expect((await complete('eve-retry', session.id)).status).toBe(500);
    } finally {
      env.DB = DB;
    }
    expect(failures).toBe(0);
    expect(await json(await registry.request(`/v0/uploads/${session.id}`, { as: 'eve-retry' }))).toMatchObject({
      state: 'open',
    });
    const retried = await complete('eve-retry', session.id);
    expect(retried.status).toBe(200);
    expect(await json(retried)).toMatchObject({ state: 'completed' });
    expect(await (await env.STAGING!.get(`drafts/${draft.id}/uploads/${session.id}`))!.text()).toBe('RIFF');
  });

  test('refuse unsafe or colliding paths and replace a file sent again', async () => {
    const draft = await newDraft('fay');
    expect((await startUpload('fay', draft.id, '../evil.bms', 1)).status).toBe(422);
    expect((await startUpload('fay', draft.id, 'C:/evil.bms', 1)).status).toBe(422);
    const first = await uploadFile('fay', draft.id, 'song/a.bms', new Uint8Array([1]));
    expect((await startUpload('fay', draft.id, 'Song/A.BMS', 1)).status).toBe(409);
    const second = await uploadFile('fay', draft.id, 'song/a.bms', new Uint8Array([2, 2]));
    const listed = await json(await registry.request(`/v0/drafts/${draft.id}/uploads`, { as: 'fay' }));
    expect(listed.items.map((item: { id: string }) => item.id)).toEqual([second]);
    expect(await env.STAGING!.head(`drafts/${draft.id}/uploads/${first}`)).toBeNull();
  });

  test('keep a draft within its quota', async () => {
    const draft = await newDraft('gus');
    const tooLarge = await startUpload('gus', draft.id, 'big.wav', UPLOAD_LIMITS.fileBytes + 1);
    expect(tooLarge.status).toBe(413);
    for (let index = 0; index < UPLOAD_LIMITS.totalBytes / UPLOAD_LIMITS.fileBytes; index += 1) {
      expect((await startUpload('gus', draft.id, `part${index}.wav`, UPLOAD_LIMITS.fileBytes)).status).toBe(201);
    }
    const over = await startUpload('gus', draft.id, 'one-more.wav', 1);
    expect(over.status).toBe(413);
    expect((await json(over)).code).toBe('quota-exceeded');
  });

  test('expire after a day', async () => {
    const draft = await newDraft('hal');
    const session = await json(await startUpload('hal', draft.id, 'late.wav', 1));
    registry.state.clock += 25 * 60 * 60 * 1000;
    const late = await putPart('hal', session.id, 1, new Uint8Array(1));
    expect(late.status).toBe(409);
    expect((await json(late)).code).toBe('upload-expired');
  });
});

function sendBundle(as: string, draftId: string, files: Zippable) {
  const body = zipSync(files);
  return registry.request(`/v0/drafts/${draftId}/upload-bundles`, {
    method: 'POST',
    as,
    headers: { 'content-type': 'application/zip', 'content-length': String(body.length) },
    body,
  });
}

const stored = (bytes: number[]): Zippable[string] => [new Uint8Array(bytes), { level: 0 }];

/** A claim of `bytes` at `path`, with the proof a holder of the bytes makes for the draft. */
function claimOf(draftId: string, path: string, bytes: Uint8Array) {
  const prefix = claimProofPrefix(draftId);
  const proved = new Uint8Array(prefix.length + bytes.length);
  proved.set(prefix);
  proved.set(bytes, prefix.length);
  return { path, size: bytes.length, sha256: sha256HexOfBytes(bytes), proof: sha256HexOfBytes(proved) };
}

function sendClaims(as: string, draftId: string, files: unknown[]) {
  return registry.request(`/v0/drafts/${draftId}/upload-claims`, { method: 'POST', as, json: { files } });
}

/** Stores `bytes` as a blob, as an earlier preparation of anyone's would have. */
async function storeBlob(bytes: Uint8Array) {
  await env.ARTIFACTS!.put(blobKey(sha256HexOfBytes(bytes)), bytes);
}

describe('upload claims', () => {
  test('take a file the Registry holds for whoever proves they have its bytes, and nothing is sent', async () => {
    const kick = new TextEncoder().encode('RIFF claimed kick');
    await storeBlob(kick);
    const draft = await newDraft('claim-amy');
    const earlier = await uploadFile('claim-amy', draft.id, 'song/kick.wav', new Uint8Array([9]));
    const response = await sendClaims('claim-amy', draft.id, [claimOf(draft.id, 'song/kick.wav', kick)]);
    expect(response.status).toBe(200);
    const { items, deferred } = await json(response);
    expect(deferred).toEqual([]);
    expect(items).toMatchObject([{ path: 'song/kick.wav', size: kick.length }]);
    const listed = await json(await registry.request(`/v0/drafts/${draft.id}/uploads`, { as: 'claim-amy' }));
    expect(listed.items).toMatchObject([{ id: items[0].id, path: 'song/kick.wav', state: 'completed' }]);
    // The file of the same path it replaced is gone from staging, and the claimed one was never there.
    expect(await env.STAGING!.head(`drafts/${draft.id}/uploads/${earlier}`)).toBeNull();
    expect(await env.STAGING!.head(`drafts/${draft.id}/uploads/${items[0].id}`)).toBeNull();
    const row = await env.DB.prepare('select source, sha256 from upload_sessions where id = ?')
      .bind(items[0].id)
      .first();
    expect(row).toEqual({ source: 'blob', sha256: sha256HexOfBytes(kick) });
    const draftNow = await readDraft('claim-amy', draft.id);
    expect(draftNow.state).toBe('UPLOADING');
    expect((await commit('claim-amy', draft.id, draftNow.generation)).status).toBe(202);
  });

  test("leave out a file the Registry does not hold and one whose proof is not the claimant's, alike", async () => {
    const held = new TextEncoder().encode('RIFF held by the Registry');
    const unknown = new TextEncoder().encode('RIFF nobody uploaded this');
    await storeBlob(held);
    const draft = await newDraft('claim-ben');
    const other = await newDraft('claim-cat');
    const response = await sendClaims('claim-ben', draft.id, [
      claimOf(draft.id, 'song/unknown.wav', unknown),
      // The hash alone, as a manifest publishes it.
      { ...claimOf(draft.id, 'song/hash-only.wav', held), proof: '0'.repeat(64) },
      // A proof made for another draft.
      { ...claimOf(other.id, 'song/other-draft.wav', held) },
      // Another size than the blob's.
      { ...claimOf(draft.id, 'song/size.wav', held), size: held.length + 1 },
    ]);
    expect(response.status).toBe(200);
    expect(await json(response)).toEqual({ items: [], deferred: [] });
    expect((await readDraft('claim-ben', draft.id)).state).toBe('DRAFT');
  });

  test("refuse paths a BMS cannot hold, a colliding path, too many files and someone else's draft", async () => {
    const bytes = new TextEncoder().encode('RIFF for the refusals');
    await storeBlob(bytes);
    const draft = await newDraft('claim-dan');
    expect((await sendClaims('claim-dan', draft.id, [claimOf(draft.id, '../evil.wav', bytes)])).status).toBe(422);
    const twice = [claimOf(draft.id, 'a.wav', bytes), claimOf(draft.id, 'A.WAV', bytes)];
    expect((await sendClaims('claim-dan', draft.id, twice)).status).toBe(422);
    await uploadFile('claim-dan', draft.id, 'song/a.wav', new Uint8Array([1]));
    expect((await sendClaims('claim-dan', draft.id, [claimOf(draft.id, 'Song/A.WAV', bytes)])).status).toBe(409);
    const many = Array.from({ length: UPLOAD_CLAIM_LIMITS.files + 1 }, (_, index) =>
      claimOf(draft.id, `many/${index}.wav`, bytes),
    );
    expect((await sendClaims('claim-dan', draft.id, many)).status).toBe(422);
    expect((await sendClaims('claim-eve', draft.id, [claimOf(draft.id, 'a.wav', bytes)])).status).toBe(404);
  });

  test('defer the files past what one request checks, by the sizes they declare', async () => {
    const draft = await newDraft('claim-fay');
    const half = Math.floor(UPLOAD_CLAIM_LIMITS.checkedBytes / 2) + 1;
    const declared = (path: string) => ({ path, size: half, sha256: 'a'.repeat(64), proof: 'b'.repeat(64) });
    const response = await sendClaims('claim-fay', draft.id, [declared('a.wav'), declared('b.wav'), declared('c.wav')]);
    expect(await json(response)).toEqual({ items: [], deferred: ['b.wav', 'c.wav'] });
  });

  test("count a claimed file against the draft's quota", async () => {
    const bytes = new TextEncoder().encode('RIFF for the quota');
    await storeBlob(bytes);
    const draft = await newDraft('claim-gus');
    await env.DB.prepare(
      `insert into upload_sessions (id, draft_id, path, path_key, r2_key, upload_id, expected_size, state, created_by_account_sub, created_at, expires_at)
       values ('quota-filler', ?1, 'filler.bin', 'filler.bin', 'quota-filler', '', ?2, 'completed', 'x', 0, 0)`,
    )
      .bind(draft.id, UPLOAD_LIMITS.totalBytes)
      .run();
    const refused = await sendClaims('claim-gus', draft.id, [claimOf(draft.id, 'song/kick.wav', bytes)]);
    expect(refused.status).toBe(413);
  });
});

describe('upload bundles', () => {
  test('complete each small file of a bundle at once and replace a file of the same path', async () => {
    const draft = await newDraft('kit');
    const earlier = await uploadFile('kit', draft.id, 'song/kick.ogg', new Uint8Array([9]));
    const response = await sendBundle('kit', draft.id, {
      'song/kick.ogg': stored([1, 2]),
      'song/曲.bms': stored([3]),
      'song/empty.ogg': stored([]),
    });
    expect(response.status).toBe(201);
    const { items } = await json(response);
    expect(items.map((item: { path: string; size: number }) => [item.path, item.size])).toEqual([
      ['song/kick.ogg', 2],
      ['song/曲.bms', 1],
      ['song/empty.ogg', 0],
    ]);
    const listed = await json(await registry.request(`/v0/drafts/${draft.id}/uploads`, { as: 'kit' }));
    expect(
      listed.items.map((item: { path: string; state: string; expectedSize: number }) => [item.path, item.state]),
    ).toEqual([
      ['song/empty.ogg', 'completed'],
      ['song/kick.ogg', 'completed'],
      ['song/曲.bms', 'completed'],
    ]);
    const kick = items.find((item: { path: string }) => item.path === 'song/kick.ogg');
    const object = await env.STAGING!.get(`drafts/${draft.id}/uploads/${kick.id}`);
    expect(new Uint8Array(await object!.arrayBuffer())).toEqual(new Uint8Array([1, 2]));
    expect(await env.STAGING!.head(`drafts/${draft.id}/uploads/${earlier}`)).toBeNull();
    const draftNow = await readDraft('kit', draft.id);
    expect(draftNow.state).toBe('UPLOADING');
    expect((await commit('kit', draft.id, draftNow.generation)).status).toBe(202);
  });

  test('refuse compressed entries, unsafe or colliding paths, and an oversized body', async () => {
    const draft = await newDraft('lou');
    const compressed = await sendBundle('lou', draft.id, { 'a.ogg': [new Uint8Array(100), { level: 6 }] });
    expect(compressed.status).toBe(422);
    expect((await sendBundle('lou', draft.id, { '../evil.bms': stored([1]) })).status).toBe(422);
    expect((await sendBundle('lou', draft.id, { 'a.ogg': stored([1]), 'A.OGG': stored([2]) })).status).toBe(422);
    await uploadFile('lou', draft.id, 'song/a.bms', new Uint8Array([1]));
    expect((await sendBundle('lou', draft.id, { 'Song/A.BMS': stored([1]) })).status).toBe(409);
    const notZip = await registry.request(`/v0/drafts/${draft.id}/upload-bundles`, {
      method: 'POST',
      as: 'lou',
      headers: { 'content-length': '3' },
      body: new Uint8Array([1, 2, 3]),
    });
    expect(notZip.status).toBe(422);
    const tooLong = await registry.request(`/v0/drafts/${draft.id}/upload-bundles`, {
      method: 'POST',
      as: 'lou',
      headers: { 'content-length': String(UPLOAD_BUNDLE_LIMITS.bodyBytes + 1) },
      body: new Uint8Array(1),
    });
    expect(tooLong.status).toBe(413);
    const listed = await json(await registry.request(`/v0/drafts/${draft.id}/uploads`, { as: 'lou' }));
    expect(listed.items.map((item: { path: string }) => item.path)).toEqual(['song/a.bms']);
    expect((await sendBundle('ben', draft.id, { 'b.ogg': stored([1]) })).status).toBe(404);
  });
});

describe('inventory commit', () => {
  test('fixes the files of a generation once, queues its scan, and reopens on a new file', async () => {
    const draft = await newDraft('ida');
    await uploadFile('ida', draft.id, 'song/7key.bms', new TextEncoder().encode('#TITLE x\n'));
    const pending = await json(await startUpload('ida', draft.id, 'song/kick.wav', 4));
    const incomplete = await commit('ida', draft.id, 1);
    expect(incomplete.status).toBe(409);
    expect((await json(incomplete)).issues).toEqual([{ path: 'song/kick.wav', message: 'not completed' }]);
    expect((await registry.request(`/v0/uploads/${pending.id}`, { method: 'DELETE', as: 'ida' })).status).toBe(204);
    expect((await commit('ida', draft.id, 2)).status).toBe(409);
    const idempotencyKey = key();
    const committed = await commit('ida', draft.id, 1, idempotencyKey);
    expect(committed.status).toBe(202);
    const body = await json(committed);
    expect(body).toMatchObject({
      draft: { state: 'UPLOADED', generation: 1 },
      job: { kind: 'scan', state: 'queued', generation: 1, retryable: false },
    });
    expect(await json(await commit('ida', draft.id, 1, idempotencyKey))).toEqual(body);
    expect((await commit('ida', draft.id, 1)).status).toBe(409);
    expect(await json(await registry.request(`/v0/jobs/${body.job.id}`, { as: 'ida' }))).toMatchObject({
      id: body.job.id,
      kind: 'scan',
    });
    expect((await registry.request(`/v0/jobs/${body.job.id}`, { as: 'ben' })).status).toBe(404);
    const inventory = await env.DB.prepare('select path, generation from upload_inventory where draft_id = ?')
      .bind(draft.id)
      .all();
    expect(inventory.results).toEqual([{ path: 'song/7key.bms', generation: 1 }]);
    expect((await readDraft('ida', draft.id)).latestJob).toMatchObject({ id: body.job.id });
    await startUpload('ida', draft.id, 'song/snare.wav', 1);
    expect(await readDraft('ida', draft.id)).toMatchObject({ state: 'UPLOADING', generation: 2 });
  });

  test('returns a draft whose files are all taken back to DRAFT', async () => {
    const draft = await newDraft('jon');
    const session = await uploadFile('jon', draft.id, 'only.bms', new Uint8Array([1]));
    expect((await registry.request(`/v0/uploads/${session}`, { method: 'DELETE', as: 'jon' })).status).toBe(204);
    expect((await readDraft('jon', draft.id)).state).toBe('DRAFT');
    const audits = await env.DB.prepare(
      "select count(*) as n from audit_events where target_id = ? and action = 'upload.abort'",
    )
      .bind(session)
      .first<{ n: number }>();
    expect(audits?.n).toBe(1);
  });

  test('can be deleted with their files until a job holds them', async () => {
    const draft = await newDraft('kai');
    const done = await uploadFile('kai', draft.id, 'song/a.bms', new Uint8Array([1, 2]));
    const open = await json(await startUpload('kai', draft.id, 'song/b.wav', 4));
    const remove = (as: string, id: string) => registry.request(`/v0/drafts/${id}`, { method: 'DELETE', as });
    expect((await remove('lou', draft.id)).status).toBe(404);
    expect((await remove('kai', draft.id)).status).toBe(204);
    expect((await registry.request(`/v0/drafts/${draft.id}`, { as: 'kai' })).status).toBe(404);
    expect((await registry.request(`/v0/uploads/${open.id}`, { as: 'kai' })).status).toBe(404);
    expect(await env.STAGING!.head(`drafts/${draft.id}/uploads/${done}`)).toBeNull();
    const audits = await env.DB.prepare(
      "select count(*) as n from audit_events where target_id = ? and action = 'draft.delete'",
    )
      .bind(draft.id)
      .first<{ n: number }>();
    expect(audits?.n).toBe(1);

    const held = await newDraft('kai');
    await uploadFile('kai', held.id, 'song/a.bms', new Uint8Array([1]));
    expect((await commit('kai', held.id, 1)).status).toBe(202);
    const refused = await remove('kai', held.id);
    expect(refused.status).toBe(409);
    expect((await readDraft('kai', held.id)).state).toBe('UPLOADED');
  });

  test('can be archived out of the list and restored unchanged, by those who may author them', async () => {
    const draft = await newDraft('ned');
    const other = await newDraft('ned');
    const before = await readDraft('ned', draft.id);
    const listed = async (query = '') =>
      (await json(await registry.request(`/v0/drafts${query}`, { as: 'ned' }))).items.map(
        (item: { id: string }) => item.id,
      );
    const archive = (as: string, method: 'PUT' | 'DELETE') =>
      registry.request(`/v0/drafts/${draft.id}/archive`, { method, as });

    expect((await archive('lou', 'PUT')).status).toBe(404);
    expect((await archive('ned', 'PUT')).status).toBe(204);
    const { archivedAt } = await readDraft('ned', draft.id);
    expect(archivedAt).toEqual(expect.any(String));
    expect((await archive('ned', 'PUT')).status).toBe(204);
    // Archiving again keeps the first time, and only the flag changed.
    expect(await readDraft('ned', draft.id)).toEqual({ ...before, archivedAt });
    expect(await listed()).toEqual([other.id]);
    expect(await listed('?archived=true')).toEqual([draft.id]);

    expect((await archive('lou', 'DELETE')).status).toBe(404);
    expect((await archive('ned', 'DELETE')).status).toBe(204);
    expect((await archive('ned', 'DELETE')).status).toBe(204);
    expect(await readDraft('ned', draft.id)).toEqual(before);
    expect(new Set(await listed())).toEqual(new Set([draft.id, other.id]));
    expect(await listed('?archived=true')).toEqual([]);
    const { results } = await env.DB.prepare(
      "select action from audit_events where target_id = ? and action <> 'draft.create' order by created_at, id",
    )
      .bind(draft.id)
      .all();
    expect(results).toEqual([{ action: 'draft.archive' }, { action: 'draft.restore' }]);
  });
});

describe('file dates', () => {
  const modifiedAtOf = async (id: string) =>
    (await env.DB.prepare('select modified_at from upload_sessions where id = ?').bind(id).first())?.modified_at;

  test('an upload keeps the time the client gives its file, and refuses one without an offset', async () => {
    const draft = await newDraft('date-ann');
    const body = { path: 'song/a.bms', size: 1, modifiedAt: '2008-05-01T21:30:13+09:00' };
    const response = await registry.request(`/v0/drafts/${draft.id}/uploads`, {
      method: 'POST',
      as: 'date-ann',
      key: key(),
      json: body,
    });
    expect(response.status).toBe(201);
    expect(await modifiedAtOf((await json(response)).id)).toBe('2008-05-01T21:30:13+09:00');
    const undated = await json(await startUpload('date-ann', draft.id, 'song/b.bms', 1));
    expect(await modifiedAtOf(undated.id)).toBeNull();
    const bad = await registry.request(`/v0/drafts/${draft.id}/uploads`, {
      method: 'POST',
      as: 'date-ann',
      key: key(),
      json: { ...body, modifiedAt: '2008-05-01T12:30:13Z' },
    });
    expect(bad.status).toBe(422);
  });

  test('a bundle keeps the times its entries record, with the offset of the clock that dated them', async () => {
    const draft = await newDraft('date-bob');
    const stamp = new Uint8Array(5);
    stamp[0] = 1;
    new DataView(stamp.buffer).setInt32(1, Date.UTC(2008, 4, 1, 12, 30, 12) / 1000, true);
    // fflate writes the DOS fields from the local getters: this Date's are 21:30:12, nine hours ahead of the stamp.
    const mtime = new Date(2008, 4, 1, 21, 30, 12);
    const { items } = await json(
      await sendBundle('date-bob', draft.id, {
        'song/a.bms': [new Uint8Array([1]), { level: 0, mtime, extra: { 0x5455: stamp } }],
        'song/b.bms': [new Uint8Array([2]), { level: 0, mtime: new Date(1980, 0, 1) }],
      }),
    );
    expect(await modifiedAtOf(items[0].id)).toBe('2008-05-01T21:30:12+09:00');
    expect(await modifiedAtOf(items[1].id)).toBeNull();
  });

  test('a claim keeps the time the client gives its file', async () => {
    const kick = new TextEncoder().encode('RIFF dated claimed kick');
    await storeBlob(kick);
    const draft = await newDraft('date-cat');
    const { items } = await json(
      await sendClaims('date-cat', draft.id, [
        { ...claimOf(draft.id, 'song/kick.wav', kick), modifiedAt: '2008-05-01T21:30:13+09:00' },
      ]),
    );
    expect(await modifiedAtOf(items[0].id)).toBe('2008-05-01T21:30:13+09:00');
  });
});
