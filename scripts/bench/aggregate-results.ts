import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadExportsBenchmarkSnapshot, resolveCLIValue, runCLIMain, UnsupportedSnapshotError } from './cli-utils.ts';
import type { BenchmarkTaskStats, ExportsBenchmarkSnapshot } from './exports.types.ts';
import { median, resolveComparisonHz } from './task-stats.ts';

interface CLIDefaults {
  outputPath: string;
}

interface CLIOptions {
  inputPaths: string[];
  outputPath: string;
}

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repositoryDir = resolve(scriptDir, '../..');

const DEFAULTS: CLIDefaults = {
  outputPath: resolve(repositoryDir, 'tmp/bench/exports-aggregated.json'),
};

const BENCHMARK_RESULT_FIELDS = [
  'hz',
  'medianHz',
  'meanMs',
  'p50Ms',
  'p75Ms',
  'p99Ms',
  'minMs',
  'maxMs',
  'rmePercent',
  'sampleCount',
  'totalTimeMs',
] as const satisfies readonly (keyof BenchmarkTaskStats)[];

export async function aggregateBenchmarkSnapshotsFromFiles(
  inputPaths: readonly string[],
): Promise<ExportsBenchmarkSnapshot> {
  const snapshots = await Promise.all(inputPaths.map((inputPath) => loadExportsBenchmarkSnapshot(inputPath)));
  return aggregateBenchmarkSnapshots(snapshots);
}

export function aggregateBenchmarkSnapshots(snapshots: readonly ExportsBenchmarkSnapshot[]): ExportsBenchmarkSnapshot {
  if (snapshots.length === 0) {
    throw new Error('At least one benchmark snapshot is required.');
  }

  const [firstSnapshot, ...remainingSnapshots] = snapshots;
  for (const snapshot of remainingSnapshots) {
    assertCompatibleSnapshot(firstSnapshot, snapshot);
  }

  const aggregatedResults: Record<string, BenchmarkTaskStats> = {};
  const resultKeys = Object.keys(firstSnapshot.results).sort((left, right) => left.localeCompare(right));

  for (const key of resultKeys) {
    const values = snapshots.map((snapshot) => snapshot.results[key]);
    aggregatedResults[key] = aggregateTaskStats(values);
  }

  return {
    ...firstSnapshot,
    createdAt: new Date().toISOString(),
    aggregation: {
      strategy: 'median',
      runCount: snapshots.length,
    },
    results: aggregatedResults,
  };
}

/**
 * Aggregates the given snapshots into one file. Snapshots of another schema version, as a base commit's tools may write,
 * are skipped: no file is written, and the report compares nothing.
 */
export async function runAggregateBenchmarkSnapshotsCLI(
  args: readonly string[] = process.argv.slice(2),
): Promise<ExportsBenchmarkSnapshot | undefined> {
  const options = parseArgs([...args], DEFAULTS);
  const snapshot = await aggregateBenchmarkSnapshotsFromFiles(options.inputPaths).catch((error: unknown) => {
    if (error instanceof UnsupportedSnapshotError) return undefined;
    throw error;
  });
  if (snapshot === undefined) {
    process.stderr.write('The benchmark snapshots are of another schema version; none were aggregated.\n');
    return undefined;
  }

  await mkdir(dirname(options.outputPath), { recursive: true });
  await writeFile(options.outputPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');

  process.stdout.write(`Aggregated ${options.inputPaths.length} benchmark snapshots into ${options.outputPath}\n`);
  if (snapshot.aggregation) {
    process.stdout.write(`Strategy=${snapshot.aggregation.strategy} runCount=${snapshot.aggregation.runCount}\n`);
  }
  return snapshot;
}

function assertCompatibleSnapshot(expected: ExportsBenchmarkSnapshot, actual: ExportsBenchmarkSnapshot): void {
  const checks = [
    ['gitSha', expected.gitSha ?? '', actual.gitSha ?? ''],
    ['nodeVersion', expected.nodeVersion, actual.nodeVersion],
    ['platform', expected.platform, actual.platform],
    ['options', stableStringify(expected.options), stableStringify(actual.options)],
    ['exports', stableStringify(expected.exports), stableStringify(actual.exports)],
    ['totals', stableStringify(expected.totals), stableStringify(actual.totals)],
    ['skipped', stableStringify(expected.skipped), stableStringify(actual.skipped)],
    ['revisions', stableStringify(expected.revisions ?? {}), stableStringify(actual.revisions ?? {})],
    [
      'resultKeys',
      stableStringify(Object.keys(expected.results).sort((left, right) => left.localeCompare(right))),
      stableStringify(Object.keys(actual.results).sort((left, right) => left.localeCompare(right))),
    ],
  ] as const;

  for (const [label, expectedValue, actualValue] of checks) {
    if (expectedValue !== actualValue) {
      throw new Error(`Benchmark snapshots are incompatible: ${label} does not match.`);
    }
  }
}

function stableStringify(value: unknown): string {
  return JSON.stringify(value);
}

function aggregateTaskStats(values: readonly BenchmarkTaskStats[]): BenchmarkTaskStats {
  const aggregated = {} as BenchmarkTaskStats;
  for (const field of BENCHMARK_RESULT_FIELDS) {
    const aggregatedValue = median(values.map((value) => value[field]));
    aggregated[field] = field === 'sampleCount' ? Math.round(aggregatedValue) : aggregatedValue;
  }
  const iterations = values.map((value) => value.iterationsPerSample ?? 1);
  if (values.some((value) => value.iterationsPerSample !== undefined)) {
    aggregated.iterationsPerSample = Math.round(median(iterations));
  }
  // Keep every run's figure: the comparison reads their spread to tell a change from run-to-run noise.
  aggregated.runMedianHz = values.map((value) => resolveComparisonHz(value));
  return aggregated;
}

function parseArgs(args: string[], defaults: CLIDefaults): CLIOptions {
  const options: CLIOptions = {
    inputPaths: [],
    outputPath: defaults.outputPath,
  };

  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (token === '--') {
      continue;
    }
    if (token === '--help' || token === '-h') {
      printUsage(defaults);
      process.exit(0);
    }

    if (token === '--output') {
      options.outputPath = resolveCLIValue(args[index + 1], '--output');
      index += 1;
      continue;
    }

    if (token === '--input') {
      options.inputPaths.push(resolveCLIValue(args[index + 1], '--input'));
      index += 1;
      continue;
    }

    if (token.startsWith('-')) {
      throw new Error(`Unknown option: ${token}`);
    }

    options.inputPaths.push(token);
  }

  if (options.inputPaths.length === 0) {
    throw new Error('At least one benchmark snapshot input path is required.');
  }

  return options;
}

function printUsage(defaults: CLIDefaults): void {
  const lines = [
    'Usage: pnpm run bench:aggregate -- [options] <input...>',
    '',
    'Essential options:',
    '  <input...>               Benchmark snapshot paths to aggregate',
    `  --output <path>          Output snapshot path (default: ${defaults.outputPath})`,
    '',
    'Advanced options:',
    '  --input <path>           Add an input snapshot path (can be repeated)',
    '',
    'Developer options:',
    '  -h, --help               Show this help',
  ];
  process.stdout.write(`${lines.join('\n')}\n`);
}

runCLIMain(import.meta.url, () => runAggregateBenchmarkSnapshotsCLI());
