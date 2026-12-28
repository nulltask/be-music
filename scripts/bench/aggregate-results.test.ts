import { describe, expect, it } from 'vite-plus/test';
import { aggregateBenchmarkSnapshots } from './aggregate-results.ts';
import type { ExportsBenchmarkSnapshot } from './exports.types.ts';

function createSnapshot(
  hz: number,
  meanMs: number,
  overrides: Partial<ExportsBenchmarkSnapshot> = {},
): ExportsBenchmarkSnapshot {
  return {
    schemaVersion: 1,
    createdAt: '2026-03-09T00:00:00.000Z',
    gitSha: 'abc123',
    nodeVersion: 'v22.0.0',
    platform: 'linux',
    options: {
      timeMs: 200,
      warmupTimeMs: 100,
      packages: ['shared-utils'],
      includeInteractive: false,
    },
    exports: {
      'shared-utils': ['clamp'],
      'chart-source': [],
      'chart-model': [],
      'chart-parser': [],
      'chart-writer': [],
      'chart-editor': [],
      'audio-sample': [],
      'audio-synth': [],
      'service-avatar': [],
      'registry-schema': [],
      'chart-audio-renderer': [],
      'player-engine': [],
      'player-node-audio': [],
      'player-terminal': [],
      'player-scene-model': [],
      'skin-lr2': [],
      'skin-beatoraja': [],
      'player-skin-sdk': [],
      'player-browser': [],
      'player-ui': [],
      'player-ui-react': [],
      'player-ui-vue': [],
    },
    totals: {
      exported: 1,
      benchmarked: 1,
      skipped: 0,
      filteredOut: 0,
    },
    skipped: {},
    results: {
      'shared-utils.clamp': {
        hz,
        medianHz: hz,
        meanMs,
        p50Ms: meanMs,
        p75Ms: meanMs + 1,
        p99Ms: meanMs + 2,
        minMs: meanMs - 1,
        maxMs: meanMs + 3,
        rmePercent: 1,
        sampleCount: 100,
        totalTimeMs: 200,
      },
    },
    ...overrides,
  };
}

describe('aggregateBenchmarkSnapshots', () => {
  it('aggregates benchmark task stats by median', () => {
    const aggregated = aggregateBenchmarkSnapshots([
      createSnapshot(100, 10),
      createSnapshot(140, 8),
      createSnapshot(120, 9),
    ]);

    expect(aggregated.aggregation).toEqual({
      strategy: 'median',
      runCount: 3,
    });
    expect(aggregated.results['shared-utils.clamp'].hz).toBe(120);
    expect(aggregated.results['shared-utils.clamp'].medianHz).toBe(120);
    expect(aggregated.results['shared-utils.clamp'].meanMs).toBe(9);
    expect(aggregated.results['shared-utils.clamp'].p50Ms).toBe(9);
    expect(aggregated.results['shared-utils.clamp'].p99Ms).toBe(11);
    // Every run's figure is kept, for the comparison's noise check.
    expect(aggregated.results['shared-utils.clamp'].runMedianHz).toEqual([100, 140, 120]);
    expect(aggregated.results['shared-utils.clamp'].iterationsPerSample).toBeUndefined();
  });

  it('keeps the median batch size of batched runs', () => {
    const batched = (hz: number, iterations: number) => {
      const snapshot = createSnapshot(hz, 1000 / hz);
      snapshot.results['shared-utils.clamp']!.iterationsPerSample = iterations;
      return snapshot;
    };
    const aggregated = aggregateBenchmarkSnapshots([batched(100, 400), batched(110, 500), batched(90, 450)]);
    expect(aggregated.results['shared-utils.clamp'].iterationsPerSample).toBe(450);
  });

  it('aggregates medianHz independently from mean hz', () => {
    const aggregated = aggregateBenchmarkSnapshots([
      createSnapshot(80, 12, {
        results: {
          'shared-utils.clamp': {
            hz: 80,
            medianHz: 100,
            meanMs: 12,
            p50Ms: 10,
            p75Ms: 13,
            p99Ms: 14,
            minMs: 9,
            maxMs: 15,
            rmePercent: 1,
            sampleCount: 100,
            totalTimeMs: 200,
          },
        },
      }),
      createSnapshot(200, 5, {
        results: {
          'shared-utils.clamp': {
            hz: 200,
            medianHz: 140,
            meanMs: 5,
            p50Ms: 8,
            p75Ms: 6,
            p99Ms: 7,
            minMs: 4,
            maxMs: 8,
            rmePercent: 1,
            sampleCount: 100,
            totalTimeMs: 200,
          },
        },
      }),
      createSnapshot(90, 11, {
        results: {
          'shared-utils.clamp': {
            hz: 90,
            medianHz: 120,
            meanMs: 11,
            p50Ms: 9,
            p75Ms: 12,
            p99Ms: 13,
            minMs: 8,
            maxMs: 14,
            rmePercent: 1,
            sampleCount: 100,
            totalTimeMs: 200,
          },
        },
      }),
    ]);

    expect(aggregated.results['shared-utils.clamp'].hz).toBe(90);
    expect(aggregated.results['shared-utils.clamp'].medianHz).toBe(120);
    expect(aggregated.results['shared-utils.clamp'].p50Ms).toBe(9);
  });

  it('rejects incompatible snapshots', () => {
    expect(() =>
      aggregateBenchmarkSnapshots([
        createSnapshot(100, 10),
        createSnapshot(120, 9, {
          options: {
            timeMs: 500,
            warmupTimeMs: 100,
            packages: ['shared-utils'],
            includeInteractive: false,
          },
        }),
      ]),
    ).toThrow('Benchmark snapshots are incompatible');
  });

  it('keeps the revisions of the cases, which every run must share', () => {
    const revisions = { 'shared-utils.clamp': 2 };
    const run = () => createSnapshot(100, 10, { revisions });
    expect(aggregateBenchmarkSnapshots([run(), run()]).revisions).toEqual(revisions);
    expect(() => aggregateBenchmarkSnapshots([run(), createSnapshot(100, 10)])).toThrow('revisions does not match');
  });
});
