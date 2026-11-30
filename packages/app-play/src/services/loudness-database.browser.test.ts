import type { LoudnessCacheRecord } from '@be-music/player-browser/audio';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';
import { createIndexedDBLoudnessStore, LOUDNESS_DB_NAME } from './loudness-database.ts';

function resetDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(LOUDNESS_DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

beforeEach(resetDatabase);
afterEach(resetDatabase);

const RECORD: LoudnessCacheRecord = {
  schemaVersion: 1,
  analyzerVersion: 'loudnorm-v1/@ffmpeg/core@0.12.10',
  mixVersion: 'web-audio-mix-v1',
  chartHash: 'chart',
  audioAssetsHash: 'samples',
  sampleRate: 48_000,
  channels: 2,
  integratedLufs: -9.5,
  truePeakDbtp: -0.4,
  durationSeconds: 125,
  analyzedAt: 1_700_000_000_000,
};

test('a measurement kept on one page is read on the next, and a missing one misses', async () => {
  await createIndexedDBLoudnessStore()!.set('mix', RECORD);
  const reopened = createIndexedDBLoudnessStore()!;
  expect(await reopened.get('mix')).toEqual(RECORD);
  expect(await reopened.get('other')).toBeUndefined();
});

test('a later measurement of the same mix replaces the earlier one', async () => {
  const store = createIndexedDBLoudnessStore()!;
  await store.set('mix', RECORD);
  await store.set('mix', { ...RECORD, integratedLufs: -12 });
  expect(await createIndexedDBLoudnessStore()!.get('mix')).toMatchObject({ integratedLufs: -12 });
});
