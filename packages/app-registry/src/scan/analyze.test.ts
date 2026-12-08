import { computeChartFingerprint } from '@be-music/chart-model';
import { parseBMSBytes } from '@be-music/chart-parser/core';
import { md5HexOfBytes, sha256HexOfBytes } from '@be-music/shared-utils/hash';
import { describe, expect, test } from 'vite-plus/test';
import {
  analyzeDraftFiles,
  caseInsensitiveLookup,
  chartFormatOf,
  chartPathsToRead,
  fileRoleOf,
  MAX_CHART_BYTES,
  MAX_CHARTS,
  MAX_SCAN_CHART_BYTES,
} from './analyze.ts';

const encode = (text: string) => new TextEncoder().encode(text);

function chartFile(path: string, text: string) {
  const bytes = encode(text);
  return { file: { path, size: bytes.length, sha256: sha256HexOfBytes(bytes) }, bytes };
}

function asset(path: string) {
  return { path, size: 4, sha256: '0'.repeat(64) };
}

const SEVEN_KEY = [
  '#TITLE Example',
  '#ARTIST Someone',
  '#BPM 150',
  '#WAV01 kick.wav',
  '#WAV02 Snare.WAV',
  '#WAV03 missing.wav',
  '#BMP01 bga.png',
  '#00111:01020300',
  '#00104:01',
  '#00118:01',
].join('\n');

describe('analyzeDraftFiles', () => {
  test('identifies charts as the player does and resolves their assets with its rules', () => {
    const chart = chartFile('song/7key.bme', SEVEN_KEY);
    const report = analyzeDraftFiles({
      generation: 3,
      files: [chart.file, asset('song/kick.ogg'), asset('song/snare.wav'), asset('song/bga.png'), asset('readme.txt')],
      chartBytes: new Map([[chart.file.path, chart.bytes]]),
    });
    expect(report.files.map((file) => [file.path, file.role])).toEqual([
      ['readme.txt', 'other'],
      ['song/7key.bme', 'chart'],
      ['song/bga.png', 'image'],
      ['song/kick.ogg', 'audio'],
      ['song/snare.wav', 'audio'],
    ]);
    expect(report.charts).toEqual([
      {
        path: 'song/7key.bme',
        format: 'bme',
        sha256: chart.file.sha256,
        md5: md5HexOfBytes(chart.bytes),
        chartFingerprint: computeChartFingerprint(parseBMSBytes(chart.bytes), { chartPath: 'song/7key.bme' }),
        encoding: expect.any(String),
        mode: '7',
        title: 'Example',
        artist: 'Someone',
        bpm: 150,
        features: ['bga'],
        requiredCapabilities: ['bms', 'event-bga'],
        assetRefs: ['song/kick.ogg', 'song/snare.wav', 'song/bga.png'],
        missingAudio: ['missing.wav'],
        missingImages: [],
        resolutionComplete: false,
      },
    ]);
    expect(report.issues).toEqual([expect.objectContaining({ severity: 'warning', code: 'missing-audio' })]);
    expect(report.summary).toEqual({ files: 5, bytes: chart.file.size + 16, charts: 1, errors: 0, warnings: 1 });
    expect(report.generation).toBe(3);
  });

  test('reports a draft without charts, unreadable or oversized charts and LRX as such', () => {
    expect(analyzeDraftFiles({ generation: 1, files: [asset('a.wav')], chartBytes: new Map() }).issues).toEqual([
      expect.objectContaining({ severity: 'error', code: 'no-charts' }),
    ]);
    const broken = chartFile('broken.bmson', '{ not json');
    const report = analyzeDraftFiles({
      generation: 1,
      files: [broken.file, { path: 'huge.bms', size: 9 * 1024 * 1024, sha256: '1'.repeat(64) }, asset('x.lrs')],
      chartBytes: new Map([[broken.file.path, broken.bytes]]),
    });
    expect(report.issues.map((issue) => [issue.code, issue.severity])).toEqual([
      ['chart-unreadable', 'error'],
      ['chart-too-large', 'error'],
      ['unsupported-chart-format', 'warning'],
    ]);
    expect(report.summary.errors).toBe(2);
  });

  test('refuses chart bytes that do not match their hash, and caps the chart count', () => {
    const chart = chartFile('a.bms', '#TITLE A');
    expect(() =>
      analyzeDraftFiles({
        generation: 1,
        files: [{ ...chart.file, sha256: '0'.repeat(64) }],
        chartBytes: new Map([[chart.file.path, chart.bytes]]),
      }),
    ).toThrow('do not match');
    const files = Array.from({ length: MAX_CHARTS + 1 }, (_, index) => chartFile(`c${index}.bms`, `#TITLE ${index}`));
    const report = analyzeDraftFiles({
      generation: 1,
      files: files.map((entry) => entry.file),
      chartBytes: new Map(files.map((entry) => [entry.file.path, entry.bytes])),
    });
    expect(report.charts).toHaveLength(MAX_CHARTS);
    expect(report.issues[0]).toMatchObject({ code: 'too-many-charts', severity: 'error' });
  });

  test('tells PMS from BME nine-key and marks double play', () => {
    const pms = chartFile('p.pms', '#TITLE P\n#00111:01\n#00112:01\n#00113:01\n#00114:01\n#00115:01\n#00122:01');
    const dp = chartFile('d.bms', '#TITLE D\n#00118:01\n#00128:01');
    const report = analyzeDraftFiles({
      generation: 1,
      files: [pms.file, dp.file],
      chartBytes: new Map([
        [pms.file.path, pms.bytes],
        [dp.file.path, dp.bytes],
      ]),
    });
    const byPath = new Map(report.charts.map((chart) => [chart.path, chart]));
    expect(byPath.get('p.pms')?.mode).toBe('9-pms');
    expect(byPath.get('d.bms')).toMatchObject({
      mode: '14',
      features: ['double-play'],
      requiredCapabilities: ['bms', 'dp'],
    });
  });

  test('marks a chart that plays a sound at a frequency of its own', () => {
    const pitched = chartFile('f.bms', '#TITLE F\n#EXWAV01 f 22050 kick.wav\n#00111:01');
    const panned = chartFile('p.bms', '#TITLE P\n#EXWAV01 p 5000 kick.wav\n#00111:01');
    const report = analyzeDraftFiles({
      generation: 1,
      files: [pitched.file, panned.file],
      chartBytes: new Map([
        [pitched.file.path, pitched.bytes],
        [panned.file.path, panned.bytes],
      ]),
    });
    const byPath = new Map(report.charts.map((chart) => [chart.path, chart]));
    expect(byPath.get('f.bms')?.features).toEqual(['exwav-frequency']);
    expect(byPath.get('p.bms')?.features).toEqual([]);
  });
});

describe('file helpers', () => {
  test('classify paths by extension, case-insensitively', () => {
    expect(chartFormatOf('A/B.BMSON')).toBe('bmson');
    expect(chartFormatOf('x.lrs')).toBeUndefined();
    expect(fileRoleOf('x.lrs')).toBe('chart');
    expect(fileRoleOf('movie.WMV')).toBe('video');
    expect(fileRoleOf('.wav')).toBe('other');
  });

  test('look paths up without case, keeping the first spelling', () => {
    const lookup = caseInsensitiveLookup(['Song/Kick.WAV', 'song/kick.wav']);
    expect(lookup('song\\KICK.wav')).toBe('Song/Kick.WAV');
    expect(lookup('nothing')).toBeUndefined();
  });
});

describe('chartPathsToRead', () => {
  test('reads charts only, in path order, up to the chart count', () => {
    const files = [
      { path: 'b.bms', size: 10 },
      { path: 'kick.wav', size: 10 },
      { path: 'a.bme', size: 10 },
      ...Array.from({ length: MAX_CHARTS }, (_, index) => ({
        path: `z/${String(index).padStart(3, '0')}.bms`,
        size: 1,
      })),
    ];
    const paths = chartPathsToRead(files);
    expect(paths.size).toBe(MAX_CHARTS);
    expect(paths.has('a.bme') && paths.has('b.bms')).toBe(true);
    expect(paths.has('kick.wav')).toBe(false);
    expect(paths.has(`z/${MAX_CHARTS - 1}.bms`)).toBe(false);
  });

  test('leaves out a chart over the file limit and stops at the total the scan holds', () => {
    const count = Math.floor(MAX_SCAN_CHART_BYTES / MAX_CHART_BYTES);
    const files = [
      { path: '0-huge.bms', size: MAX_CHART_BYTES + 1 },
      ...Array.from({ length: count + 1 }, (_, index) => ({ path: `${index + 1}.bms`, size: MAX_CHART_BYTES })),
      { path: 'small.bms', size: 1 },
    ];
    const paths = chartPathsToRead(files);
    expect(paths.has('0-huge.bms')).toBe(false);
    expect(paths.size).toBe(count + (MAX_SCAN_CHART_BYTES % MAX_CHART_BYTES === 0 ? 0 : 1));
    expect(paths.has(`${count + 1}.bms`)).toBe(false);
  });

  test('a chart left unread is reported, not analyzed', () => {
    const report = analyzeDraftFiles({
      generation: 1,
      files: [{ path: 'a.bms', size: 10, sha256: 'x' }],
      chartBytes: new Map(),
    });
    expect(report.issues).toEqual([
      expect.objectContaining({ code: 'chart-too-large', message: expect.stringContaining('together') }),
    ]);
  });
});
