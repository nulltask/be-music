import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import { chartFingerprintsByHash } from './chart-hashes.ts';
import type { Env } from './env.ts';
import { startTestBindings } from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  const fingerprint = (digit: string) => `bmfp0:${digit.repeat(64)}`;
  await env.DB.batch([
    env.DB.prepare(
      `insert into chart (chart_fingerprint, note_count, play_fingerprints, document_key) values (?1, 1, '[]', 'd1'),
         (?2, 1, '[]', 'd2')`,
    ).bind(fingerprint('1'), fingerprint('2')),
    env.DB.prepare(
      `insert into confirmed_chart_file (kind, hash, chart_fingerprint, confirmed_by, confirmed_at)
       values (?, ?, ?, 'players', 0), (?, ?, ?, 'players', 0), (?, ?, ?, 'players', 0)`,
    ).bind(
      'md5',
      'a'.repeat(32),
      fingerprint('1'),
      'sha256',
      'b'.repeat(64),
      fingerprint('2'),
      'md5',
      'c'.repeat(32),
      fingerprint('2'),
    ),
  ]);
}, 60_000);

afterAll(async () => {
  await dispose();
});

test('answers the chart fingerprints the aliases know, by kind and hash', async () => {
  const found = await chartFingerprintsByHash(env.DB, [
    { kind: 'md5', hash: 'a'.repeat(32) },
    { kind: 'sha256', hash: 'b'.repeat(64) },
    // The same hex as an alias of the other kind is a different file.
    { kind: 'sha256', hash: 'c'.repeat(64) },
    { kind: 'md5', hash: 'f'.repeat(32) },
    { kind: 'md5', hash: 'not hex' },
  ]);
  expect(found).toEqual({
    [`md5:${'a'.repeat(32)}`]: [`bmfp0:${'1'.repeat(64)}`],
    [`sha256:${'b'.repeat(64)}`]: [`bmfp0:${'2'.repeat(64)}`],
  });
  expect(await chartFingerprintsByHash(env.DB, [])).toEqual({});
});
