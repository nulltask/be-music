import { chartHashKey } from '@be-music/registry-schema';
import { describe, expect, test } from 'vite-plus/test';
import { checkTableEntries, externalChartHashes } from './entry-check.ts';

const md5 = (digit: string) => digit.repeat(32);
const sha256 = (digit: string) => digit.repeat(64);
const none = new Map<string, Set<string>>();

test('externalChartHashes lists the hashes of the entries that link no Release', () => {
  expect(
    externalChartHashes([
      { md5: md5('1'), sha256: sha256('1'), level: '1' },
      { md5: md5('2'), level: '1', releaseId: 'r' },
      { md5: md5('3'), level: '1' },
    ]),
  ).toEqual([
    { kind: 'md5', hash: md5('1') },
    { kind: 'sha256', hash: sha256('1') },
    { kind: 'md5', hash: md5('3') },
  ]);
});

describe('checkTableEntries', () => {
  const releases = new Map([
    [
      'r',
      {
        trackId: 't',
        charts: [
          { md5: md5('1'), sha256: sha256('1'), fingerprint: 'f1' },
          { md5: md5('1'), sha256: sha256('2'), fingerprint: 'f2' },
        ],
      },
    ],
  ]);

  test('gives a linked entry the chart its hashes name, the first where the MD5 alone names several', () => {
    const entries = [
      { md5: md5('1'), level: '1', releaseId: 'r' },
      { md5: md5('1'), sha256: sha256('2'), level: '2', releaseId: 'r', url: 'https://example.com/' },
    ];
    expect(checkTableEntries(entries, releases, none, (trackId) => `/tracks/${trackId}`)).toEqual({
      entries: [
        { ...entries[0], sha256: sha256('1'), url: '/tracks/t', chartFingerprint: 'f1' },
        { ...entries[1], chartFingerprint: 'f2' },
      ],
      issues: [],
    });
    expect(checkTableEntries(entries, releases, none).entries[0]).not.toHaveProperty('url');
  });

  test('reports a Release that is not listed and a chart the Release does not deliver', () => {
    const entries = [
      { md5: md5('1'), level: '1', releaseId: 'gone' },
      { md5: md5('9'), level: '1', releaseId: 'r' },
    ];
    expect(checkTableEntries(entries, releases, none)).toEqual({
      entries,
      issues: [
        { path: 'entries.0', message: 'The Release is not published publicly.' },
        { path: 'entries.1', message: 'The Release delivers no chart with these hashes.' },
      ],
    });
  });

  test('takes the fingerprint of the SHA-256 first, and none from a hash known by several', () => {
    const known = new Map([
      [chartHashKey({ kind: 'sha256', hash: sha256('1') }), new Set(['bySHA256'])],
      [chartHashKey({ kind: 'md5', hash: md5('1') }), new Set(['byMD5'])],
      [chartHashKey({ kind: 'md5', hash: md5('2') }), new Set(['x', 'y'])],
    ]);
    const entries = [
      { md5: md5('1'), sha256: sha256('1'), level: '1' },
      { md5: md5('1'), level: '1' },
      { md5: md5('2'), level: '1' },
    ];
    expect(checkTableEntries(entries, releases, known).entries).toEqual([
      { ...entries[0], chartFingerprint: 'bySHA256' },
      { ...entries[1], chartFingerprint: 'byMD5' },
      entries[2],
    ]);
  });
});
