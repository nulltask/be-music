import { readBlob } from './storage/blob-read.ts';
import { unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { claimProofPrefix } from './drafts/claim-proof.ts';
import { zipModifiedTimes } from './drafts/modified-time.ts';
import { DEFAULT_TERMS_VERSION } from './drafts/rights.ts';
import type { Env } from './env.ts';
import { archiveStream, buildOriginalArchive, readArchiveIndex } from './prepare/archive-run.ts';
import { PREVIEW_TTL_MS } from './prepare/preview.ts';
import { blobKey } from './prepare/run.ts';
import { MAX_CHART_BYTES, type ScanReport } from './scan/analyze.ts';
import { bmpText, createTestRegistry, startTestBindings, wavText } from './test-support/support.ts';
import { sha256Hex, sha256HexOfBytes } from '@be-music/shared-utils/hash';

let env: Env;

/** The bytes of a ZIP the Registry keeps the index of, made of the files' blobs as the Delivery Worker makes it. */
async function zipOf(sha256: string): Promise<Uint8Array> {
  const index = await readArchiveIndex(env.ARTIFACTS!, sha256);
  return new Uint8Array(await new Response(archiveStream(env.ARTIFACTS!, blobKey, index!)).arrayBuffer());
}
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
const key = () => `prepare-key-${(keyCounter += 1)}`;
const CHART = '#TITLE Song\n#ARTIST Ann\n#WAV01 kick.wav\n#00111:01\n#00118:01';
const uses = { originalDownload: false, webPlayback: true, derivatives: false, bemuseDistribution: false };

/** A claim of `text` at `path`, with the proof a holder of the file makes for the draft. */
function claimOf(draftId: string, path: string, text: string) {
  const bytes = new TextEncoder().encode(text);
  const prefix = claimProofPrefix(draftId);
  const proved = new Uint8Array(prefix.length + bytes.length);
  proved.set(prefix);
  proved.set(bytes, prefix.length);
  return { path, size: bytes.length, sha256: sha256HexOfBytes(bytes), proof: sha256HexOfBytes(proved) };
}

/**
 * A scanned draft of `as` with a chart and its sound, its generation and its ID. With `claimed` the files are not
 * sent: the draft claims them, which takes blobs an earlier preparation stored. `dates` gives files their times.
 */
async function scannedDraft(
  as: string,
  rights: typeof uses = uses,
  files: Record<string, string> = { 'song/a.bms': CHART, 'song/kick.wav': 'RIFF' },
  claimed = false,
  dates: Record<string, string> = {},
) {
  const dated = (path: string) => (dates[path] === undefined ? {} : { modifiedAt: dates[path] });
  const publisherId = await registry.artistOf(as);
  const draft = await json(
    await registry.request('/v0/drafts', {
      method: 'POST',
      as,
      key: key(),
      json: { publisherId, config: { rights } },
    }),
  );
  if (claimed) {
    const response = await registry.request(`/v0/drafts/${draft.id}/upload-claims`, {
      method: 'POST',
      as,
      json: {
        files: Object.entries(files).map(([path, text]) => ({ ...claimOf(draft.id, path, text), ...dated(path) })),
      },
    });
    expect((await json(response)).items).toHaveLength(Object.keys(files).length);
  }
  for (const [path, text] of claimed ? [] : Object.entries(files)) {
    // The files are uploaded as UTF-8: a binary header must be ASCII to arrive as it was written.
    if (/\P{ASCII}/u.test(text)) throw new Error(`${path} is not ASCII.`);
    const bytes = new TextEncoder().encode(text);
    const session = await json(
      await registry.request(`/v0/drafts/${draft.id}/uploads`, {
        method: 'POST',
        as,
        key: key(),
        json: { path, size: bytes.length, ...dated(path) },
      }),
    );
    await registry.request(`/v0/uploads/${session.id}/parts/1`, {
      method: 'PUT',
      as,
      headers: { 'content-length': String(bytes.length) },
      body: bytes,
    });
    await registry.request(`/v0/uploads/${session.id}/complete`, { method: 'POST', as, key: key() });
  }
  await registry.request(`/v0/drafts/${draft.id}/inventory/commit`, {
    method: 'POST',
    as,
    key: key(),
    headers: { 'if-match': '"1"' },
  });
  await registry.runBackground();
  const scanned = await json(await registry.request(`/v0/drafts/${draft.id}`, { as }));
  expect(scanned.state).toBe('SCANNED');
  return { id: draft.id as string, generation: scanned.generation as number };
}

const declare = (as: string, id: string, declared: typeof uses = uses) =>
  registry.request(`/v0/drafts/${id}/rights-declarations`, {
    method: 'POST',
    as,
    key: key(),
    json: { role: 'author', uses: declared, termsVersion: DEFAULT_TERMS_VERSION },
  });

const prepare = (as: string, id: string, generation: number) =>
  registry.request(`/v0/drafts/${id}/prepare`, {
    method: 'POST',
    as,
    key: key(),
    headers: { 'if-match': `"${generation}"` },
  });

describe('prepare', () => {
  test('needs the rights declared first', async () => {
    const { id, generation } = await scannedDraft('prep-ann');
    const refused = await prepare('prep-ann', id, generation);
    expect(refused.status).toBe(409);
    expect((await json(refused)).code).toBe('rights-undeclared');
  });

  test('stores the blobs, writes a valid manifest and makes the draft READY', async () => {
    const { id, generation } = await scannedDraft('prep-ben');
    await declare('prep-ben', id);
    const started = await prepare('prep-ben', id, generation);
    expect(started.status).toBe(202);
    expect(await json(started)).toMatchObject({ kind: 'prepare', state: 'queued' });
    expect((await json(await registry.request(`/v0/drafts/${id}`, { as: 'prep-ben' }))).state).toBe('PREPARING');
    await registry.runBackground();
    expect((await json(await registry.request(`/v0/drafts/${id}`, { as: 'prep-ben' }))).state).toBe('READY');
    const { manifest, summary } = await json(await registry.request(`/v0/drafts/${id}/prepared`, { as: 'prep-ben' }));
    expect(manifest).toMatchObject({
      schemaVersion: '0.0.0',
      issuer: 'https://registry.localhost',
      publisher: { name: 'PREP-BEN' },
      track: { title: 'Song', artist: 'Ann' },
      profiles: [{ id: 'native-web' }],
    });
    expect(summary).toMatchObject({ profiles: ['native-web'], charts: 1, blobs: 2, excludedCharts: [] });
    expect(await env.ARTIFACTS!.head(blobKey(sha256Hex('RIFF')))).not.toBeNull();
  });

  test('publishes the count of a scan made before #CONDITIONAL blocks counted under the algorithm of its time', async () => {
    const chart = `${CHART}\n#CONDITIONAL 2\n#DEFAULT\n#00211:0101\n#ENDCONDITIONAL`;
    const files = { 'song/a.bms': chart, 'song/kick.wav': 'RIFF' };
    const { id, generation } = await scannedDraft('prep-new', uses, files);
    await declare('prep-new', id);
    await prepare('prep-new', id, generation);
    await registry.runBackground();
    const { manifest } = await json(await registry.request(`/v0/drafts/${id}/prepared`, { as: 'prep-new' }));
    expect(manifest.charts[0].noteCount).toEqual({ value: 4, algorithm: 'be-music-unconditional-v0' });
  });

  test('does not prepare from a scan report of another version, and says why', async () => {
    const { id, generation } = await scannedDraft('prep-old', uses);
    const job = await env.DB.prepare(`select report_key from jobs where draft_id = ? and kind = 'scan'`)
      .bind(id)
      .first<{ report_key: string }>();
    const report = await (await env.STAGING!.get(job!.report_key))!.json<ScanReport>();
    expect(report.version).toBe(0);
    await env.STAGING!.put(job!.report_key, JSON.stringify({ ...report, version: 1 }));
    expect((await registry.request(`/v0/drafts/${id}/scan-report`, { as: 'prep-old' })).status).toBe(404);
    await declare('prep-old', id);
    await prepare('prep-old', id, generation);
    await registry.runBackground();
    const prepared = await env.DB.prepare(
      `select state, progress_json from jobs where draft_id = ? and kind = 'prepare'`,
    )
      .bind(id)
      .first<{ state: string; progress_json: string }>();
    expect(prepared).toMatchObject({ state: 'failed', progress_json: expect.stringContaining('another version') });
  });

  test('gathers small sounds into a bundle the preview serves', async () => {
    const chart = '#TITLE Song\n#ARTIST Ann\n#WAV01 kick.wav\n#WAV02 snare.wav\n#00111:01\n#00118:02';
    const files = { 'song/a.bms': chart, 'song/kick.wav': 'RIFFkick', 'song/snare.wav': 'RIFFsnare' };
    const { id, generation } = await scannedDraft('prep-kai', uses, files);
    await declare('prep-kai', id);
    await prepare('prep-kai', id, generation);
    await registry.runBackground();
    const { manifest, summary } = await json(await registry.request(`/v0/drafts/${id}/prepared`, { as: 'prep-kai' }));
    expect(summary).toMatchObject({ bundles: 1 });
    const [profile] = manifest.profiles;
    const bundle = profile.bundles[0].blob;
    expect(bundle).toMatchObject({ sha256: sha256Hex('RIFFkickRIFFsnare'), size: 17 });
    expect(profile.assets).toMatchObject([
      { sourcePath: 'song/kick.wav', bundleSlice: { offset: 0, length: 8, sha256: sha256Hex('RIFFkick') } },
      { sourcePath: 'song/snare.wav', bundleSlice: { offset: 8, length: 9, sha256: sha256Hex('RIFFsnare') } },
    ]);
    const preview = await json(await registry.request(`/v0/drafts/${id}/previews`, { method: 'POST', as: 'prep-kai' }));
    const served = await registry.request(new URL(bundle.url, preview.manifestURL).pathname);
    expect(await served.text()).toBe('RIFFkickRIFFsnare');
  });

  test('holds the settings while it runs, and a settings edit after a cancelled one returns to SCANNED', async () => {
    const draft = await scannedDraft('prep-eve');
    await declare('prep-eve', draft.id);
    const job = await json(await prepare('prep-eve', draft.id, draft.generation));
    const edit = (generation: number) =>
      registry.request(`/v0/drafts/${draft.id}`, {
        method: 'PATCH',
        as: 'prep-eve',
        headers: { 'if-match': `"${generation}"` },
        json: { track: { title: 'Renamed' } },
      });
    const held = await edit(draft.generation);
    expect(held.status).toBe(409);
    expect(await json(held)).toMatchObject({ code: 'invalid-state' });
    await registry.request(`/v0/jobs/${job.id}/cancel`, { method: 'POST', as: 'prep-eve' });
    await registry.runBackground();
    expect(await json(await edit(draft.generation))).toMatchObject({
      state: 'SCANNED',
      generation: draft.generation + 1,
    });
    expect((await prepare('prep-eve', draft.id, draft.generation + 1)).status).toBe(202);
    await registry.runBackground();
    const ready = await json(await registry.request(`/v0/drafts/${draft.id}`, { as: 'prep-eve' }));
    expect(ready).toMatchObject({ state: 'READY', config: { track: { title: 'Renamed' } } });
  });

  test('serves a preview to whoever holds the link, until the draft changes', async () => {
    const { id, generation } = await scannedDraft('prep-cid');
    await declare('prep-cid', id);
    await prepare('prep-cid', id, generation);
    await registry.runBackground();
    const preview = await json(await registry.request(`/v0/drafts/${id}/previews`, { method: 'POST', as: 'prep-cid' }));
    expect(preview.playURL).toMatch(/^https:\/\/play\./);
    expect(new URL(preview.playURL).searchParams.get('release')).toBe(preview.manifestURL);
    const path = new URL(preview.manifestURL).pathname;
    const manifest = await registry.request(path);
    expect(manifest.headers.get('access-control-allow-origin')).toBe('*');
    expect(manifest.headers.get('cache-control')).toBe('private, no-store');
    const body = await json(manifest);
    const chart = body.sourceFiles.find((file: { path: string }) => file.path === 'song/a.bms');
    const file = await registry.request(path.replace('manifest.json', chart.url));
    expect(file.headers.get('content-type')).toBe('text/plain');
    expect(await file.text()).toBe(CHART);
    // A blob the manifest does not deliver is not served, even if stored.
    expect((await registry.request(path.replace('manifest.json', `files/${'0'.repeat(64)}`))).status).toBe(404);
    // A forged token is refused.
    expect((await registry.request(path.replace(/\.[^./]+\/manifest/, `.${'A'.repeat(43)}/manifest`))).status).toBe(
      404,
    );

    await registry.request(`/v0/drafts/${id}`, {
      method: 'PATCH',
      as: 'prep-cid',
      headers: { 'if-match': `"${generation}"` },
      json: { track: { title: 'Changed' } },
    });
    expect((await registry.request(path)).status).toBe(410);
  });

  test('expires a preview link', async () => {
    const { id, generation } = await scannedDraft('prep-dee');
    await declare('prep-dee', id);
    await prepare('prep-dee', id, generation);
    await registry.runBackground();
    const preview = await json(await registry.request(`/v0/drafts/${id}/previews`, { method: 'POST', as: 'prep-dee' }));
    registry.state.clock += PREVIEW_TTL_MS + 1;
    const expired = await registry.request(new URL(preview.manifestURL).pathname);
    expect(expired.status).toBe(410);
    expect(expired.headers.get('content-type')).toBe('application/problem+json');
  });
});

describe('the web profiles', () => {
  const web = { ...uses, derivatives: true };
  const chart =
    '#TITLE Song\n#ARTIST Ann\n#WAV01 kick.wav\n#WAV02 snare.wav\n#WAV03 hat.ogg\n#WAV04 tick.wav\n#BMP01 bg.bmp\n#00111:01020304\n#00104:01';
  const files = {
    'song/a.bms': chart,
    'song/kick.wav': wavText(200, 'k'),
    'song/snare.wav': wavText(100, 's'),
    'song/hat.ogg': 'OggS:hat',
    // Shorter than the Opus recipe converts.
    'song/tick.wav': wavText(10, 't'),
    'song/bg.bmp': bmpText(24),
  };
  const tag = (recipeId: string, input: string) => `${recipeId}:${sha256Hex(input).slice(0, 8)}`;

  async function prepared(
    as: string,
    rights = web,
    draftFiles: Record<string, string> = files,
    dates: Record<string, string> = {},
  ) {
    const { id, generation } = await scannedDraft(as, rights, draftFiles, false, dates);
    await declare(as, id, rights);
    await prepare(as, id, generation);
    await registry.runBackground();
    const { manifest, summary } = await json(await registry.request(`/v0/drafts/${id}/prepared`, { as }));
    return { id, generation, manifest, summary } as { id: string; generation: number; manifest: any; summary: any };
  }

  test('converts lossless sounds and BMP images for the browser profile and for the download profile', async () => {
    const before = registry.state.conversions.length;
    const { id, manifest, summary } = await prepared('web-ann');
    const ran = registry.state.conversions.slice(before).map(({ recipeId, input }) => `${recipeId} ${input.length}`);
    expect(ran.sort()).toEqual(
      [
        `web-opus-0 ${files['song/kick.wav'].length}`,
        `web-opus-0 ${files['song/snare.wav'].length}`,
        `web-webp-0 ${files['song/bg.bmp'].length}`,
        // Vorbis converts a sound too short for Opus.
        `bemuse-ogg-0 ${files['song/kick.wav'].length}`,
        `bemuse-ogg-0 ${files['song/snare.wav'].length}`,
        `bemuse-ogg-0 ${files['song/tick.wav'].length}`,
        `web-png-0 ${files['song/bg.bmp'].length}`,
      ].sort(),
    );
    expect(summary).toMatchObject({
      profiles: ['native-web-opus', 'native-web'],
      converted: { sounds: 3, images: 1, kept: 1 },
    });
    const [opus, fallback] = manifest.profiles;
    expect(opus).toMatchObject({
      kind: 'optimized',
      requiredCapabilities: ['audio-opus', 'bms', 'event-bga'],
      conversion: {
        recipeId: 'web-opus-0',
        parameters: { codec: 'libopus', bitrate: 96000, monoBitrate: 48000, imageRecipe: 'web-webp-0' },
      },
    });
    expect(fallback).toMatchObject({
      kind: 'optimized',
      requiredCapabilities: ['audio-ogg-vorbis', 'bms', 'event-bga'],
      conversion: {
        recipeId: 'bemuse-ogg-0',
        parameters: { codec: 'libvorbis', quality: 3, imageRecipe: 'web-png-0' },
      },
    });

    // Each profile bundles the files it delivers: Opus and WebP in the browser profile, Vorbis and PNG in the other.
    const kick = tag('web-opus-0', files['song/kick.wav']);
    const snare = tag('web-opus-0', files['song/snare.wav']);
    const webp = tag('web-webp-0', files['song/bg.bmp']);
    const sliceOf = (profile: any, path: string) =>
      profile.assets.find((asset: any) => asset.sourcePath === path).bundleSlice;
    expect(sliceOf(opus, 'song/kick.wav')).toMatchObject({
      sha256: sha256Hex(kick),
      length: kick.length,
      mediaType: 'audio/ogg',
    });
    expect(sliceOf(opus, 'song/snare.wav')).toMatchObject({ sha256: sha256Hex(snare), mediaType: 'audio/ogg' });
    expect(sliceOf(opus, 'song/bg.bmp')).toMatchObject({ sha256: sha256Hex(webp), mediaType: 'image/webp' });
    expect(sliceOf(opus, 'song/hat.ogg')).toMatchObject({ sha256: sha256Hex('OggS:hat'), mediaType: 'audio/ogg' });
    expect(sliceOf(opus, 'song/tick.wav')).toMatchObject({
      sha256: sha256Hex(files['song/tick.wav']),
      mediaType: 'audio/wav',
    });
    expect(sliceOf(fallback, 'song/kick.wav')).toMatchObject({
      sha256: sha256Hex(tag('bemuse-ogg-0', files['song/kick.wav'])),
      mediaType: 'audio/ogg',
    });
    expect(sliceOf(fallback, 'song/tick.wav')).toMatchObject({
      sha256: sha256Hex(tag('bemuse-ogg-0', files['song/tick.wav'])),
      mediaType: 'audio/ogg',
    });
    expect(sliceOf(fallback, 'song/hat.ogg')).toMatchObject({ sha256: sha256Hex('OggS:hat'), mediaType: 'audio/ogg' });
    expect(sliceOf(fallback, 'song/bg.bmp')).toMatchObject({
      sha256: sha256Hex(tag('web-png-0', files['song/bg.bmp'])),
      mediaType: 'image/png',
    });
    expect(opus.bundles).toHaveLength(1);
    expect(fallback.bundles).toHaveLength(1);
    expect(opus.bundles[0].blob.sha256).not.toBe(fallback.bundles[0].blob.sha256);
    expect(summary.bundles).toBe(2);
    // The source files stay the originals, and the converted file is readable by hash from its bundle.
    expect(manifest.sourceFiles.find((file: any) => file.path === 'song/kick.wav').sha256).toBe(
      sha256Hex(files['song/kick.wav']),
    );
    const convertedKey = blobKey(sha256Hex(kick));
    expect((await env.ARTIFACTS!.head(convertedKey))?.size).toBe(0);
    expect(new TextDecoder().decode(await (await readBlob(env.ARTIFACTS!, convertedKey))!.arrayBuffer())).toBe(kick);

    // The preview serves the Opus profile's bundle, with the converted bytes where the manifest says.
    const preview = await json(await registry.request(`/v0/drafts/${id}/previews`, { method: 'POST', as: 'web-ann' }));
    const served = await registry.request(new URL(opus.bundles[0].blob.url, preview.manifestURL).pathname);
    const slice = sliceOf(opus, 'song/kick.wav');
    expect((await served.text()).slice(slice.offset, slice.offset + slice.length)).toBe(kick);
  });

  test('converts nothing again when the draft is prepared again', async () => {
    const { id, generation, manifest } = await prepared('web-bob');
    const before = registry.state.conversions.length;
    await prepare('web-bob', id, generation);
    await registry.runBackground();
    expect(registry.state.conversions.length).toBe(before);
    const again = await json(await registry.request(`/v0/drafts/${id}/prepared`, { as: 'web-bob' }));
    expect(again.manifest.profiles.map((profile: any) => profile.assets)).toEqual(
      manifest.profiles.map((profile: any) => profile.assets),
    );
  });

  test('falls back to the originals when they may be downloaded', async () => {
    const rights = { ...web, originalDownload: true };
    const { manifest } = await prepared('web-cat', rights, { 'song/a.bms': CHART, 'song/kick.wav': wavText(202, 'c') });
    // The download profile stays beside the originals: it is the smaller download.
    expect(manifest.profiles.map((profile: any) => [profile.id, profile.kind])).toEqual([
      ['native-web-opus', 'optimized'],
      ['native-web', 'optimized'],
      ['native-original', 'original'],
    ]);
    expect(manifest.profiles[2].assets[0].blob.sha256).toBe(sha256Hex(wavText(202, 'c')));
  });

  test('packs the originals into a ZIP when they may be downloaded, and none when they may not', async () => {
    const rights = { ...web, originalDownload: true };
    // A file over the bundle limit is copied as a stream, its CRC-32 read beside the copy.
    const files = { 'song/a.bms': CHART, 'song/kick.wav': wavText(202, 'z'), 'song/notes.txt': 'n'.repeat(1_100_000) };
    const { manifest, summary } = await prepared('zip-ann', rights, files);
    const archive = manifest.distributions.originalArchive;
    expect(archive).toMatchObject({ mediaType: 'application/zip', url: `files/${archive.sha256}` });
    expect(summary.originalArchive).toEqual({ bytes: archive.size });
    // The ZIP is not stored: the Registry keeps its index and makes it of the files' blobs.
    expect(await env.ARTIFACTS!.head(blobKey(archive.sha256))).toBeNull();
    const stored = await zipOf(archive.sha256);
    expect(stored.length).toBe(archive.size);
    expect(sha256HexOfBytes(stored)).toBe(archive.sha256);
    const unzipped = unzipSync(stored);
    expect(Object.keys(unzipped).sort()).toEqual(Object.keys(files).sort());
    expect(new TextDecoder().decode(unzipped['song/kick.wav'])).toBe(files['song/kick.wav']);
    // The CRC-32s the preparation computed as it stored the files are the ones the blobs give: the archive is the same.
    const sources = Object.entries(files).map(([path, text]) => ({
      path,
      size: new TextEncoder().encode(text).length,
      sha256: sha256Hex(text),
    }));
    expect((await buildOriginalArchive(env.ARTIFACTS!, blobKey, sources)).sha256).toBe(archive.sha256);

    const none = await prepared('zip-bob', web, { 'song/a.bms': CHART, 'song/kick.wav': wavText(202, 'y') });
    expect(none.manifest.distributions?.originalArchive).toBeUndefined();
    expect(none.summary.originalArchive).toBeUndefined();
  });

  test('dates each file of the ZIPs as it was uploaded, a converted file as the file it was made from', async () => {
    const rights = { ...web, originalDownload: true };
    const files = { 'song/a.bms': CHART, 'song/kick.wav': wavText(202, 'w'), 'song/notes.txt': 'notes' };
    const dates = { 'song/a.bms': '2008-05-01T21:30:13+09:00', 'song/kick.wav': '2008-04-30T08:00:00+09:00' };
    const { manifest } = await prepared('zip-eve', rights, files, dates);
    const original = await zipOf(manifest.distributions.originalArchive.sha256);
    expect(Object.fromEntries(zipModifiedTimes(original, () => 0))).toEqual(dates);
    const compact = await zipOf(manifest.distributions.compactArchive.sha256);
    expect(Object.fromEntries(zipModifiedTimes(compact, () => 0))).toEqual({
      'song/a.bms': dates['song/a.bms'],
      'song/kick.ogg': dates['song/kick.wav'],
    });
  });

  test('packs the download profile into a compact ZIP where the originals may be downloaded and derivatives made', async () => {
    const rights = { ...web, originalDownload: true };
    const files = { 'song/a.bms': CHART, 'song/kick.wav': wavText(202, 'x'), 'song/notes.txt': 'notes' };
    const { manifest, summary } = await prepared('zip-cat', rights, files);
    const compact = manifest.distributions.compactArchive;
    expect(compact).toMatchObject({ mediaType: 'application/zip', url: `files/${compact.sha256}` });
    expect(summary.compactArchive).toEqual({ bytes: compact.size });
    const vorbis = manifest.profiles.find((profile: any) => profile.id === 'native-web').assets[0].blob;
    expect(vorbis.mediaType).toBe('audio/ogg');
    const unzipped = unzipSync(await zipOf(compact.sha256));
    // The charts still name kick.wav: LR2 and beatoraja find kick.ogg in its place.
    expect(Object.keys(unzipped).sort()).toEqual(['song/a.bms', 'song/kick.ogg', 'song/notes.txt']);
    expect(new TextDecoder().decode(unzipped['song/a.bms'])).toBe(CHART);
    expect(sha256HexOfBytes(unzipped['song/kick.ogg']!)).toBe(vorbis.sha256);

    const noOriginals = await prepared('zip-dan', web, { 'song/a.bms': CHART, 'song/kick.wav': wavText(202, 'v') });
    expect(noOriginals.manifest.distributions?.compactArchive).toBeUndefined();
  });

  test('keeps a file FFmpeg cannot read and the sounds of an EXWAV frequency, and converts nothing without the derivatives right', async () => {
    const broken = { 'song/a.bms': CHART, 'song/kick.wav': wavText(200, 'corrupt') };
    const kept = await prepared('web-dan', web, broken);
    expect(kept.summary).toMatchObject({ profiles: ['native-web'], converted: { sounds: 0, images: 0, kept: 2 } });
    expect(kept.manifest.profiles[0]).toMatchObject({ conversion: { recipeId: 'passthrough-0' } });

    const pitched = '#TITLE Song\n#ARTIST Ann\n#WAV01 kick.wav\n#EXWAV01 f 22050 kick.wav\n#00111:01';
    const exwav = await prepared('web-fay', web, { 'song/a.bms': pitched, 'song/kick.wav': wavText(200, 'f') });
    // Opus resamples, so the sound stays out of the browser profile; Vorbis keeps the rate the frequency is played against.
    expect(exwav.summary).toMatchObject({ profiles: ['native-web'], converted: { sounds: 1, kept: 1 } });
    expect(exwav.manifest.profiles[0]).toMatchObject({ conversion: { recipeId: 'bemuse-ogg-0' } });

    const before = registry.state.conversions.length;
    const plain = await prepared('web-eve', uses, { 'song/a.bms': CHART, 'song/kick.wav': wavText(200, 'e') });
    expect(registry.state.conversions.length).toBe(before);
    expect(plain.summary.profiles).toEqual(['native-web']);
    expect(plain.summary.converted).toBeUndefined();
  });
});

describe('claimed files', () => {
  const web = { ...uses, derivatives: true };
  // A sound to convert, one a bundle holds as it is, and a file over the bundle limit.
  const files = {
    'song/a.bms': '#TITLE Song\n#ARTIST Ann\n#WAV01 kick.wav\n#WAV02 hat.ogg\n#00111:0102',
    'song/kick.wav': wavText(200, 'c'),
    'song/hat.ogg': 'OggS:claimed hat',
    'song/notes.txt': 'c'.repeat(1_100_000),
  };

  async function prepared(as: string, rights: typeof uses, claimed: boolean) {
    const { id, generation } = await scannedDraft(as, rights, files, claimed);
    await declare(as, id, rights);
    await prepare(as, id, generation);
    await registry.runBackground();
    const draft = await json(await registry.request(`/v0/drafts/${id}`, { as }));
    const { manifest } = await json(await registry.request(`/v0/drafts/${id}/prepared`, { as }));
    return { id, state: draft.state as string, manifest: manifest as any };
  }

  test('prepare as the same files sent would, with nothing in staging and nothing converted again', async () => {
    const sent = await prepared('held-ann', web, false);
    const conversions = registry.state.conversions.length;
    const claimed = await prepared('held-bob', web, true);
    expect(claimed.state).toBe('READY');
    expect(claimed.manifest.sourceFiles).toEqual(sent.manifest.sourceFiles);
    // The chart IDs are each draft's own; what the profiles deliver is the same.
    const delivered = (manifest: any) =>
      manifest.profiles.map((profile: any) => ({ id: profile.id, assets: profile.assets, bundles: profile.bundles }));
    expect(delivered(claimed.manifest)).toEqual(delivered(sent.manifest));
    expect(registry.state.conversions.length).toBe(conversions);
    expect((await env.STAGING!.list({ prefix: `drafts/${claimed.id}/uploads/` })).objects).toEqual([]);
  });

  test('make the same ZIP of the originals, their CRC-32 read from the blobs', async () => {
    const rights = { ...web, originalDownload: true };
    const sent = await prepared('held-cat', rights, false);
    const claimed = await prepared('held-dan', rights, true);
    expect(claimed.state).toBe('READY');
    const archive = claimed.manifest.distributions.originalArchive;
    expect(archive).toEqual(sent.manifest.distributions.originalArchive);
    const unzipped = unzipSync(await zipOf(archive.sha256));
    expect(new TextDecoder().decode(unzipped['song/notes.txt'])).toBe(files['song/notes.txt']);
  });

  test('fail for good when a blob is gone, naming the file to upload again', async () => {
    await prepared('held-eve', uses, false);
    const { id, generation } = await scannedDraft('held-fay', uses, files, true);
    await declare('held-fay', id, uses);
    await env.ARTIFACTS!.delete(blobKey(sha256Hex(files['song/notes.txt'])));
    const job = await json(await prepare('held-fay', id, generation));
    await registry.runBackground();
    const failed = await json(await registry.request(`/v0/jobs/${job.id}`, { as: 'held-fay' }));
    expect(failed).toMatchObject({ state: 'failed', attempts: 1 });
    expect(failed.progress.lastError).toBe('The Registry no longer holds song/notes.txt; upload it again.');
  });
});

describe('what a preparation leaves in storage', () => {
  const blobKeys = async () => {
    const keys = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await env.ARTIFACTS!.list({ prefix: 'blobs/', ...(cursor === undefined ? {} : { cursor }) });
      for (const object of page.objects) keys.add(object.key);
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor !== undefined);
    return keys;
  };
  /** Every SHA-256 a manifest names: its source files, and what its profiles and distributions deliver. */
  const sha256sOf = (value: unknown, found = new Set<string>()): Set<string> => {
    if (Array.isArray(value)) for (const item of value) sha256sOf(item, found);
    else if (typeof value === 'object' && value !== null) {
      for (const [name, item] of Object.entries(value)) {
        if (name === 'sha256' && typeof item === 'string') found.add(item);
        else sha256sOf(item, found);
      }
    }
    return found;
  };
  const staged = async (id: string) =>
    (await env.STAGING!.list({ prefix: `drafts/${id}/uploads/` })).objects.map((object) => object.key);
  const files = (tag: string) => ({
    'song/a.bms': `#TITLE ${tag}\n#ARTIST Ann\n#WAV01 kick.wav\n#WAV02 snare.wav\n#WAV03 hat.ogg\n#00111:010203`,
    'song/hat.ogg': `OggS:${tag} hat`,
    'song/kick.wav': wavText(200, `${tag}k`),
    'song/readme.txt': `${tag} notes`,
    'song/snare.wav': wavText(200, `${tag}s`),
  });

  test('stores no bundle of originals that no profile delivers', async () => {
    const before = await blobKeys();
    const rights = { ...uses, derivatives: true };
    const { id, generation } = await scannedDraft('lean-ann', rights, files('lean'));
    await declare('lean-ann', id, rights);
    await prepare('lean-ann', id, generation);
    await registry.runBackground();
    const { manifest } = await json(await registry.request(`/v0/drafts/${id}/prepared`, { as: 'lean-ann' }));
    // The sounds are delivered converted, so the originals are in no bundle of a profile.
    expect(manifest.profiles.map((profile: { id: string }) => profile.id)).toEqual(['native-web-opus', 'native-web']);
    const named = sha256sOf(manifest);
    const made = [...(await blobKeys())].filter((key) => !before.has(key)).map((key) => key.slice('blobs/'.length));
    expect(made.length).toBeGreaterThan(Object.keys(files('lean')).length);
    expect(made.filter((sha256) => !named.has(sha256))).toEqual([]);
  });

  test('keeps the bundles of the originals where a profile delivers them', async () => {
    const before = await blobKeys();
    const rights = { ...uses, derivatives: true, originalDownload: true };
    const { id, generation } = await scannedDraft('lean-bob', rights, files('whole'));
    await declare('lean-bob', id, rights);
    await prepare('lean-bob', id, generation);
    await registry.runBackground();
    const { manifest } = await json(await registry.request(`/v0/drafts/${id}/prepared`, { as: 'lean-bob' }));
    const original = manifest.profiles.find((profile: { id: string }) => profile.id === 'native-original');
    expect(original.bundles).toHaveLength(1);
    const named = sha256sOf(manifest);
    const made = [...(await blobKeys())].filter((key) => !before.has(key)).map((key) => key.slice('blobs/'.length));
    expect(made).toContain(original.bundles[0].blob.sha256);
    expect(made.filter((sha256) => !named.has(sha256))).toEqual([]);
  });

  test('lets go of the staged files once they are blobs, and reads the blobs from then on', async () => {
    const draftFiles = files('freed');
    const { id, generation } = await scannedDraft('lean-cat', uses, draftFiles);
    expect(await staged(id)).toHaveLength(Object.keys(draftFiles).length);
    await declare('lean-cat', id, uses);
    await prepare('lean-cat', id, generation);
    await registry.runBackground();
    expect((await json(await registry.request(`/v0/drafts/${id}`, { as: 'lean-cat' }))).state).toBe('READY');
    expect(await staged(id)).toEqual([]);
    const sessions = await env.DB.prepare(
      `select source, sha256 from upload_sessions where draft_id = ? and state = 'completed' order by path`,
    )
      .bind(id)
      .all<{ source: string; sha256: string }>();
    expect(sessions.results).toEqual(
      Object.keys(draftFiles)
        .sort()
        .map((path) => ({ source: 'blob', sha256: sha256Hex(draftFiles[path as keyof typeof draftFiles]) })),
    );

    // Other settings prepare the same files again, now from the blobs: the ZIP of the originals holds them all.
    const rights = { ...uses, originalDownload: true };
    const changed = await json(
      await registry.request(`/v0/drafts/${id}`, {
        method: 'PATCH',
        as: 'lean-cat',
        headers: { 'if-match': `"${generation}"` },
        json: { rights },
      }),
    );
    await registry.runBackground();
    await declare('lean-cat', id, rights);
    const again = await json(await registry.request(`/v0/drafts/${id}`, { as: 'lean-cat' }));
    expect((await prepare('lean-cat', id, again.generation)).status).toBe(202);
    await registry.runBackground();
    expect(changed.id).toBe(id);
    expect((await json(await registry.request(`/v0/drafts/${id}`, { as: 'lean-cat' }))).state).toBe('READY');
    const { manifest } = await json(await registry.request(`/v0/drafts/${id}/prepared`, { as: 'lean-cat' }));
    const unzipped = unzipSync(await zipOf(manifest.distributions.originalArchive.sha256));
    expect(Object.keys(unzipped).sort()).toEqual(Object.keys(draftFiles).sort());
    expect(new TextDecoder().decode(unzipped['song/kick.wav'])).toBe(draftFiles['song/kick.wav']);
  });
});

describe('the web videos', () => {
  const web = { ...uses, derivatives: true };
  const chart =
    '#TITLE Song\n#ARTIST Ann\n#WAV01 hat.ogg\n#BMP01 bga.mpg\n#BMP02 Layer.WMV\n#BMP03 clip.mp4\n#00111:01\n#00104:010203';
  const files = {
    'song/a.bms': chart,
    'song/hat.ogg': 'OggS:hat',
    'song/bga.mpg': 'mpeg video '.repeat(40),
    'song/Layer.WMV': 'wmv video '.repeat(40),
    'song/clip.mp4': 'mp4 video '.repeat(40),
  };
  const tag = (input: string) => `web-vp9-0:${sha256Hex(input).slice(0, 8)}`;

  async function prepared(as: string, rights: typeof web, draftFiles: Record<string, string>) {
    const { id, generation } = await scannedDraft(as, rights, draftFiles);
    await declare(as, id, rights);
    await prepare(as, id, generation);
    await registry.runBackground();
    const { manifest, summary } = await json(await registry.request(`/v0/drafts/${id}/prepared`, { as }));
    return { id, generation, manifest, summary } as { id: string; generation: number; manifest: any; summary: any };
  }
  const callsSince = (before: number) =>
    registry.state.videoCalls
      .slice(before)
      .filter((call) => call.recipeId === 'web-vp9-0')
      .map((call) => `${call.inputExtension} ${call.state}`);
  // A small file is delivered as a slice of a bundle, which names the same hash and type as a blob does.
  const blobOf = (profile: any, path: string) => {
    const asset = profile.assets.find((a: any) => a.sourcePath === path);
    return asset.blob ?? asset.bundleSlice;
  };

  test('converts the videos no browser plays to WebM, and asks until each has ended', async () => {
    const before = registry.state.videoCalls.length;
    const { id, generation, manifest, summary } = await prepared('video-ann', web, files);
    expect(callsSince(before).sort()).toEqual(['mpg done', 'mpg running', 'wmv done', 'wmv running']);
    expect(summary).toMatchObject({
      profiles: ['native-web-opus', 'native-web'],
      converted: {
        sounds: 0,
        images: 0,
        videos: 2,
        kept: 0,
        sourceBytes: files['song/bga.mpg'].length + files['song/Layer.WMV'].length,
        convertedBytes: tag(files['song/bga.mpg']).length * 2,
      },
    });
    const [profile, download] = manifest.profiles;
    expect(profile.conversion).toMatchObject({ recipeId: 'web-vp9-0', parameters: { codec: 'libvpx-vp9' } });
    expect(profile.requiredCapabilities).not.toContain('audio-opus');
    // The download profile keeps the videos LR2 and beatoraja play.
    expect(download.conversion).toMatchObject({ recipeId: 'passthrough-0' });
    expect(blobOf(download, 'song/bga.mpg')).toMatchObject({
      sha256: sha256Hex(files['song/bga.mpg']),
      mediaType: 'video/mpeg',
    });
    // The converted video keeps the path the chart names, with the type of what it now is.
    const mpg = tag(files['song/bga.mpg']);
    expect(blobOf(profile, 'song/bga.mpg')).toMatchObject({ sha256: sha256Hex(mpg), mediaType: 'video/webm' });
    expect(blobOf(profile, 'song/Layer.WMV')).toMatchObject({ mediaType: 'video/webm' });
    expect(blobOf(profile, 'song/clip.mp4')).toMatchObject({
      sha256: sha256Hex(files['song/clip.mp4']),
      mediaType: 'video/mp4',
    });
    expect(await (await env.ARTIFACTS!.get(blobKey(sha256Hex(mpg))))!.text()).toBe(mpg);

    // Prepared again, nothing is converted again.
    const again = registry.state.videoCalls.length;
    await prepare('video-ann', id, generation);
    await registry.runBackground();
    expect(registry.state.videoCalls.length).toBe(again);
  });

  test('delivers the converted videos in the browser profile only, and the originals as they are', async () => {
    const rights = { ...web, originalDownload: true };
    const draft = { ...files, 'song/a.bms': chart.replace('hat.ogg', 'kick.wav'), 'song/kick.wav': wavText(202, 'v') };
    const { manifest } = await prepared('video-bob', rights, draft);
    expect(manifest.profiles.map((profile: any) => profile.id)).toEqual([
      'native-web-opus',
      'native-web',
      'native-original',
    ]);
    const [opus, download, original] = manifest.profiles;
    expect(opus.conversion.parameters).toMatchObject({ codec: 'libopus', videoRecipe: 'web-vp9-0' });
    expect(blobOf(opus, 'song/bga.mpg')).toMatchObject({ mediaType: 'video/webm' });
    expect(blobOf(download, 'song/bga.mpg')).toMatchObject({ mediaType: 'video/mpeg' });
    expect(blobOf(download, 'song/kick.wav')).toMatchObject({ mediaType: 'audio/ogg' });
    expect(blobOf(original, 'song/bga.mpg')).toMatchObject({
      sha256: sha256Hex(files['song/bga.mpg']),
      mediaType: 'video/mpeg',
    });
  });

  test('converts the largest of the formats a video was uploaded in, under the path the chart names', async () => {
    const draft = {
      'song/a.bms': '#TITLE Song\n#ARTIST Ann\n#WAV01 hat.ogg\n#BMP01 bga.mpg\n#00111:01\n#00104:01',
      'song/hat.ogg': 'OggS:hat',
      'song/bga.mpg': 'mpeg 352x240 '.repeat(40),
      'song/BGA.avi': 'avi 320x240 '.repeat(40),
      'song/bga.wmv': 'wmv 640x480 '.repeat(40),
    };
    const probes = registry.state.videoProbes.length;
    const calls = registry.state.videoCalls.length;
    const { manifest, summary } = await prepared('video-eve', web, draft);
    expect(registry.state.videoProbes.slice(probes).map((probe) => probe.inputExtension)).toEqual([
      'mpg',
      'avi',
      'wmv',
    ]);
    // Only the WMV is converted: it has the largest frame.
    expect(callsSince(calls)).toEqual(['wmv running', 'wmv done']);
    expect(summary.converted).toMatchObject({ videos: 1, sourceBytes: draft['song/bga.wmv'].length });
    const [browser, download] = manifest.profiles;
    expect(blobOf(browser, 'song/bga.mpg')).toMatchObject({
      sha256: sha256Hex(tag(draft['song/bga.wmv'])),
      mediaType: 'video/webm',
    });
    // The download profile keeps the file the chart names, which LR2 plays.
    expect(blobOf(download, 'song/bga.mpg')).toMatchObject({
      sha256: sha256Hex(draft['song/bga.mpg']),
      mediaType: 'video/mpeg',
    });
  });

  test('converts an MP4 the chart resolves to when it is the largest, and keeps the named video on a tie', async () => {
    const larger = {
      'song/a.bms': '#TITLE Song\n#ARTIST Ann\n#WAV01 hat.ogg\n#BMP01 bga.mpg\n#00111:01\n#00104:01',
      'song/hat.ogg': 'OggS:hat',
      'song/bga.mpg': 'mpeg 352x240 '.repeat(40),
      'song/bga.mp4': 'mp4 1280x720 '.repeat(40),
    };
    const before = registry.state.videoCalls.length;
    const resolved = await prepared('video-gus', web, larger);
    // The player plays the MP4 a chart naming the MPEG finds, so that is the path it is delivered under.
    expect(callsSince(before)).toEqual(['mp4 running', 'mp4 done']);
    expect(blobOf(resolved.manifest.profiles[0], 'song/bga.mp4')).toMatchObject({ mediaType: 'video/webm' });
  });

  test('keeps the named video on a tie, and an MP4 with no other format as it is', async () => {
    const draft = {
      'song/a.bms': '#TITLE Song\n#ARTIST Ann\n#WAV01 hat.ogg\n#BMP01 bga.mpg\n#BMP02 clip.mp4\n#00111:01\n#00104:0102',
      'song/hat.ogg': 'OggS:hat',
      'song/bga.mpg': 'mpeg 640x480 '.repeat(40),
      'song/bga.avi': 'avi 480x640 '.repeat(40),
      'song/clip.mp4': 'mp4 1920x1080 '.repeat(40),
    };
    const probes = registry.state.videoProbes.length;
    const calls = registry.state.videoCalls.length;
    const { manifest } = await prepared('video-fay', web, draft);
    // A video uploaded in one format needs no measuring.
    expect(registry.state.videoProbes.slice(probes).map((probe) => probe.inputExtension)).toEqual(['mpg', 'avi']);
    expect(callsSince(calls)).toEqual(['mpg running', 'mpg done']);
    const [browser] = manifest.profiles;
    expect(blobOf(browser, 'song/bga.mpg')).toMatchObject({ sha256: sha256Hex(tag(draft['song/bga.mpg'])) });
    expect(blobOf(browser, 'song/clip.mp4')).toMatchObject({ sha256: sha256Hex(draft['song/clip.mp4']) });
  });

  test('keeps a video FFmpeg cannot convert, and converts none without the derivatives right', async () => {
    const corrupt = { ...files, 'song/bga.mpg': 'corrupt mpeg '.repeat(40) };
    const kept = await prepared('video-cat', web, corrupt);
    expect(kept.summary.converted).toMatchObject({ videos: 1, kept: 1 });
    expect(blobOf(kept.manifest.profiles[0], 'song/bga.mpg')).toMatchObject({
      sha256: sha256Hex(corrupt['song/bga.mpg']),
      mediaType: 'video/mpeg',
    });
    const before = registry.state.videoCalls.length;
    const none = await prepared(
      'video-dan',
      { ...web, derivatives: false },
      { ...files, 'song/bga.mpg': 'other '.repeat(80) },
    );
    expect(registry.state.videoCalls.length).toBe(before);
    expect(none.summary.converted).toBeUndefined();
  });
});

describe('the preview of a release', () => {
  const web = { ...uses, derivatives: true };
  const chart = '#TITLE Song\n#ARTIST Ann\n#WAV01 hat.ogg\n#00111:01';
  const tag = (input: string) => `preview-ogg-0:${sha256Hex(input).slice(0, 8)}`;

  async function prepared(as: string, rights: typeof web, files: Record<string, string>) {
    const { id, generation } = await scannedDraft(as, rights, files);
    await declare(as, id, rights);
    await prepare(as, id, generation);
    await registry.runBackground();
    const { manifest, summary } = await json(await registry.request(`/v0/drafts/${id}/prepared`, { as }));
    return { id, generation, manifest, summary } as { id: string; generation: number; manifest: any; summary: any };
  }
  const previewCallsSince = (before: number) =>
    registry.state.videoCalls
      .slice(before)
      .filter((call) => call.recipeId === 'preview-ogg-0')
      .map((call) => `${call.sourceSha256} ${call.state}`);

  test('is made of the chart with the most notes when no chart has #PREVIEW, and is delivered', async () => {
    const hard = chart.replace('#00111:01', '#00111:01010101');
    const files = { 'song/a.bms': chart, 'song/hard.bms': hard, 'song/hat.ogg': 'OggS:preview-hat' };
    const before = registry.state.videoCalls.length;
    const { id, generation, manifest, summary } = await prepared('preview-ann', web, files);
    expect(previewCallsSince(before)).toEqual([`${sha256Hex(hard)} running`, `${sha256Hex(hard)} done`]);
    const text = tag(hard);
    const preview = { sha256: sha256Hex(text), size: text.length, mediaType: 'audio/ogg' };
    expect(manifest.presentation).toEqual({ preview: { ...preview, url: `files/${preview.sha256}` } });
    expect(manifest.charts.every((item: any) => item.presentation === undefined)).toBe(true);
    expect(summary.preview).toEqual({ bytes: text.length });

    // The author's preview link serves it before the release is out.
    const link = await json(await registry.request(`/v0/drafts/${id}/previews`, { method: 'POST', as: 'preview-ann' }));
    const base = new URL(link.manifestURL as string).pathname.replace(/manifest\.json$/, '');
    const served = await registry.request(`${base}files/${preview.sha256}`);
    expect(served.headers.get('content-type')).toBe('audio/ogg');
    expect(await served.text()).toBe(text);

    // Prepared again, it is not made again.
    const again = registry.state.videoCalls.length;
    await prepare('preview-ann', id, generation);
    await registry.runBackground();
    expect(previewCallsSince(again)).toEqual([]);
    const second = await json(await registry.request(`/v0/drafts/${id}/prepared`, { as: 'preview-ann' }));
    expect(second.manifest.presentation.preview).toMatchObject(preview);
  });

  test('is made for a chart whose #PREVIEW names no file of the draft', async () => {
    const { manifest } = await prepared('preview-bob', web, {
      'song/a.bms': `${chart}\n#PREVIEW gone.wav`,
      'song/hat.ogg': 'OggS:preview-hat',
    });
    expect(manifest.presentation.preview).toMatchObject({ mediaType: 'audio/ogg' });
  });

  test('is the file one chart names, for the charts that name none, and nothing is made', async () => {
    const before = registry.state.videoCalls.length;
    const { manifest, summary } = await prepared('preview-cat', web, {
      'song/a.bms': `${chart}\n#PREVIEW demo.ogg`,
      'song/b.bms': `${chart}\n#PLAYLEVEL 2`,
      'song/hat.ogg': 'OggS:preview-hat',
      'song/demo.ogg': 'OggS:demo',
    });
    expect(previewCallsSince(before)).toEqual([]);
    expect(summary.preview).toBeUndefined();
    const [named, unnamed] = manifest.charts;
    expect(named.presentation.preview).toMatchObject({ mediaType: 'audio/ogg' });
    expect(unnamed.presentation).toBeUndefined();
    expect(manifest.presentation.preview).toEqual(named.presentation.preview);
  });

  test('is left out when the chart cannot be rendered or derivatives are not allowed', async () => {
    const files = { 'song/a.bms': `${chart}\n#COMMENT corrupt`, 'song/hat.ogg': 'OggS:preview-hat' };
    const failed = await prepared('preview-dan', web, files);
    expect(failed.manifest.presentation).toBeUndefined();
    expect(failed.summary.preview).toBeUndefined();
    const before = registry.state.videoCalls.length;
    const { manifest } = await prepared('preview-eve', uses, files);
    expect(previewCallsSince(before)).toEqual([]);
    expect(manifest.presentation).toBeUndefined();
  });
});

describe('the Bemuse export', () => {
  const bemuse = { ...uses, derivatives: true, bemuseDistribution: true };
  const files = {
    'song/a.bms': CHART,
    'song/b.bms': '#TITLE Song [B]\n#WAV01 kick.wav\n#WAV02 hat.ogg\n#00111:0102',
    'song/kick.wav': 'RIFF',
    'song/hat.ogg': 'OggS:hat',
    'song/dp.bms': '#WAV01 kick.wav\n#00121:01',
  };

  async function prepared(as: string, rights = bemuse, uploaded: Record<string, string> = files) {
    const { id, generation } = await scannedDraft(as, rights, uploaded);
    await declare(as, id, rights);
    await prepare(as, id, generation);
    await registry.runBackground();
    const { manifest, summary } = await json(await registry.request(`/v0/drafts/${id}/prepared`, { as }));
    return { id, generation, manifest, summary } as { id: string; generation: number; manifest: any; summary: any };
  }

  test('packs the playable charts with their sounds in Ogg, and lists it in the manifest', async () => {
    const before = registry.state.conversions.length;
    const { id, manifest, summary } = await prepared('bem-ann');
    // Only the WAV goes through the Container; the Ogg is packed as it is.
    expect(registry.state.conversions.slice(before)).toEqual([
      { recipeId: 'bemuse-ogg-0', inputExtension: 'wav', input: 'RIFF' },
    ]);
    expect(summary.bemuse).toEqual({
      charts: 2,
      chunks: 1,
      bytes: 14 + 'OggS:RIFF'.length + 'OggS:hat'.length,
      excludedCharts: [{ path: 'song/dp.bms', reason: 'unsupported-keys' }],
    });
    const chartIds = manifest.charts
      .filter((chart: { sourcePath: string }) => chart.sourcePath !== 'song/dp.bms')
      .map((chart: { chartId: string }) => chart.chartId);
    expect(manifest.distributions).toEqual({ bemuse: { manifestURL: 'bemuse/bemuse-song.json', chartIds } });

    const preview = await json(await registry.request(`/v0/drafts/${id}/previews`, { method: 'POST', as: 'bem-ann' }));
    // The signed link stays with the Registry and Be-Music Play: no other site is named.
    const links = Object.entries(preview).filter(([name]) => name.endsWith('URL'));
    expect(links.map(([name, url]) => [name, new URL(url as string).hostname])).toEqual([
      ['manifestURL', 'localhost'],
      ['playURL', 'play.be-music.app'],
      ['embedURL', 'play.be-music.app'],
      ['bemuseSongURL', 'localhost'],
    ]);
    const base = new URL(preview.bemuseSongURL).pathname.replace('bemuse-song.json', '');
    const song = await json(await registry.request(`${base}bemuse-song.json`));
    expect(song).toMatchObject({ title: 'Song', artist: 'Ann', bpm: 130 });
    expect(song.charts.map((chart: { file: string; keys: string }) => [chart.file, chart.keys])).toEqual([
      ['a.bms', '7K'],
      ['b.bms', '5K'],
    ]);
    const chart = await registry.request(`${base}a.bms`);
    expect(chart.headers.get('access-control-allow-origin')).toBe('*');
    expect(await chart.text()).toBe(CHART);
    const metadata = await json(await registry.request(`${base}assets/metadata.json`));
    expect(metadata.files.map((file: { name: string }) => file.name)).toEqual(['kick.ogg', 'hat.ogg']);
    const chunk = new Uint8Array(
      await (await registry.request(`${base}assets/${metadata.refs[0].path}`)).arrayBuffer(),
    );
    expect(new TextDecoder().decode(chunk.subarray(14))).toBe('OggS:RIFFOggS:hat');
    expect((await registry.request(`${base}%2E%2E/a.bms`)).status).toBe(404);
    expect((await registry.request(`${base}assets/x.exe`)).status).toBe(404);
  });

  test('leaves out a chart too large to parse in the Worker, which the release still delivers', async () => {
    const { manifest, summary } = await prepared('bem-lou', bemuse, {
      'song/a.bms': CHART,
      'song/big.bms': `${CHART}\n${';'.repeat(MAX_CHART_BYTES)}`,
      'song/kick.wav': 'RIFF',
    });
    expect(summary.excludedCharts).toEqual([]);
    expect(summary.bemuse).toMatchObject({
      charts: 1,
      excludedCharts: [{ path: 'song/big.bms', reason: 'too-large' }],
    });
    expect(manifest.charts).toHaveLength(2);
  });

  test('reuses its conversions when the draft is prepared again', async () => {
    await prepared('bem-ben');
    const before = registry.state.conversions.length;
    const { id } = await prepared('bem-cid');
    // The same WAV, already converted for another draft, is not converted again.
    expect(registry.state.conversions.length).toBe(before);
    expect(
      (await json(await registry.request(`/v0/drafts/${id}/prepared`, { as: 'bem-cid' }))).summary.bemuse.charts,
    ).toBe(2);
  });

  test('packs the Vorbis the download profile made, converting each sound once', async () => {
    const before = registry.state.conversions.length;
    const kick = wavText(200, 'b');
    const { id, generation } = await scannedDraft('bem-eve', bemuse, { ...files, 'song/kick.wav': kick });
    await declare('bem-eve', id, bemuse);
    await prepare('bem-eve', id, generation);
    await registry.runBackground();
    const { manifest, summary } = await json(await registry.request(`/v0/drafts/${id}/prepared`, { as: 'bem-eve' }));
    const vorbis = registry.state.conversions.slice(before).filter((call) => call.recipeId === 'bemuse-ogg-0');
    expect(vorbis).toHaveLength(1);
    expect(summary.bemuse).toMatchObject({ charts: 2 });
    const download = manifest.profiles.find((profile: any) => profile.id === 'native-web');
    const slice = download.assets.find((asset: any) => asset.sourcePath === 'song/kick.wav').bundleSlice;
    // The chunk holds the same Vorbis the download profile delivers.
    const preview = await json(await registry.request(`/v0/drafts/${id}/previews`, { method: 'POST', as: 'bem-eve' }));
    const base = new URL(preview.bemuseSongURL).pathname.replace('bemuse-song.json', '');
    const metadata = await json(await registry.request(`${base}assets/metadata.json`));
    const chunk = await (await registry.request(`${base}assets/${metadata.refs[0].path}`)).text();
    const converted = `bemuse-ogg-0:${sha256Hex(kick).slice(0, 8)}`;
    expect(slice.sha256).toBe(sha256Hex(converted));
    expect(chunk).toContain(converted);
  });

  test('leaves the export out when converting is not allowed', async () => {
    const { manifest, summary } = await prepared('bem-dee', { ...uses, bemuseDistribution: true });
    expect(summary.bemuse).toMatchObject({ charts: 0, skipped: 'conversion-not-allowed' });
    expect(manifest.distributions).toBeUndefined();
  });
});
