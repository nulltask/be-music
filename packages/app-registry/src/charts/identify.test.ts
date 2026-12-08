import { computeChartFingerprint } from '@be-music/chart-model';
import { parseBMSBytes } from '@be-music/chart-parser/core';
import { md5HexOfBytes, sha256HexOfBytes } from '@be-music/shared-utils/hash';
import { describe, expect, test } from 'vite-plus/test';
import { TEST_CHART } from '../test-support/drafts.ts';
import { identifyChartFile } from './identify.ts';

const bytes = new TextEncoder().encode(TEST_CHART);

describe('identifyChartFile', () => {
  test('reads the hashes, chart fingerprint, title and artist of a chart file', () => {
    expect(identifyChartFile('folder/song.bms', bytes)).toEqual({
      identity: {
        sha256: sha256HexOfBytes(bytes),
        md5: md5HexOfBytes(bytes),
        chartFingerprint: computeChartFingerprint(parseBMSBytes(bytes), { chartPath: 'song.bms' }),
        format: 'bms',
        title: 'Song',
        artist: 'Ann',
      },
    });
  });

  test('names an untitled chart by its file and refuses what is not a chart', () => {
    const untitled = new TextEncoder().encode('#00111:01');
    expect(identifyChartFile('dir/untitled.bme', untitled)).toMatchObject({ identity: { title: 'untitled.bme' } });
    expect(identifyChartFile('kick.wav', bytes)).toEqual({ problem: expect.stringContaining('Not a chart file') });
  });
});
