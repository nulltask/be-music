import type { Profile } from '@be-music/registry-schema';
import { sha256HexOfBytes } from '@be-music/shared-utils/hash';
import { expect, test } from 'vite-plus/test';
import { analyzeDraftFiles } from './analyze.ts';
import { analyzeLargeChart, largeChartHeaderLine, type LargeChartHeader } from './large-chart.ts';

const bytes = new TextEncoder().encode('#TITLE Large\n#WAV01 Kick.wav\n#WAV02 main.wav\n#00111:0102');
const file = { path: 'song/a.bms', size: bytes.length, sha256: sha256HexOfBytes(bytes) };
const kick = { path: 'song/kick.wav', size: 4, sha256: '0'.repeat(64) };

/** The stream the Durable Object sends, whole. */
function input(header: LargeChartHeader, chart = bytes): Uint8Array {
  const line = largeChartHeaderLine(header);
  const whole = new Uint8Array(line.length + chart.length);
  whole.set(line);
  whole.set(chart, line.length);
  return whole;
}

test('makes of a chart what the scan makes of it in the Worker', () => {
  const files = [file, kick];
  const scanned = analyzeDraftFiles({ generation: 1, files, chartBytes: new Map([[file.path, bytes]]) });
  const analysis = analyzeLargeChart(input({ chart: file, paths: files.map(({ path }) => path) }));
  expect(analysis.chart).toMatchObject({ title: 'Large', assetRefs: ['song/kick.wav'], missingAudio: ['main.wav'] });
  expect(analysis.chart).toEqual(scanned.charts[0]);
  // The scan adds what only it can tell, that no chart is complete.
  expect(scanned.issues).toEqual([...analysis.issues, expect.objectContaining({ code: 'no-playable-charts' })]);
});

test('resolves the sounds of the main BMS for an add-on', () => {
  const blob = { sha256: 'a'.repeat(64), size: 10, mediaType: 'audio/wav', url: '/main' };
  const profile: Profile = {
    id: 'main',
    kind: 'original',
    chartIds: [],
    requiredCapabilities: [],
    assets: [{ sourcePath: 'song/main.wav', blob }],
  };
  const { chart } = analyzeLargeChart(
    input({ chart: file, paths: [file.path, kick.path], base: { profiles: [profile] } }),
  );
  expect(chart).toMatchObject({ assetRefs: ['song/kick.wav', 'song/main.wav'], resolutionComplete: true });
});

test('reports a chart that cannot be parsed', () => {
  const broken = new TextEncoder().encode('{ not json');
  const chart = { path: 'a.bmson', size: broken.length, sha256: sha256HexOfBytes(broken) };
  expect(analyzeLargeChart(input({ chart, paths: [] }, broken))).toEqual({
    issues: [expect.objectContaining({ code: 'chart-unreadable', path: 'a.bmson' })],
  });
});

test('refuses an input cut short, or other bytes than the listed ones', () => {
  const whole = input({ chart: file, paths: [] });
  expect(() => analyzeLargeChart(whole.subarray(0, -1))).toThrow('bytes, not');
  expect(() => analyzeLargeChart(whole.subarray(0, 10))).toThrow('no header line');
  expect(() => analyzeLargeChart(input({ chart: { ...file, sha256: '0'.repeat(64) }, paths: [] }))).toThrow('SHA-256');
});
