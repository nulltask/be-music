import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { Bench } from 'tinybench';
import * as jsonAPI from '@be-music/chart-source';
import * as parserAPI from '@be-music/chart-parser';
import type { RenderResult } from '@be-music/chart-audio-renderer';
import { LARGE_BMS_TEXT, LARGE_BMSON_TEXT } from './chart-fixtures.ts';
import { parseNonNegativeCLINumber, parsePositiveCLINumber, resolveCLIValue, runCLIMain } from './cli-utils.ts';
import {
  convertTaskResult,
  createSingleIterationStats,
  MAX_ITERATIONS_PER_SAMPLE,
  resolveComparisonHz,
  resolveIterationsPerSample,
  scaleBatchedStats,
  TARGET_SAMPLE_MS,
} from './task-stats.ts';
import {
  PACKAGE_NAMES,
  type PackageName,
  type BenchFixtures,
  type BenchmarkCaseDefinition,
  type BenchmarkTaskStats,
  type ExportsBenchmarkCLIOverrides,
  type ExportsBenchmarkSnapshot,
} from './exports.types.ts';
import { PACKAGE_DEFINITIONS, registerAllExportsBenchmarkCases } from './packages/index.ts';

interface CLIDefaults {
  outputPath: string;
  timeMs: number;
  warmupTimeMs: number;
  packages: readonly PackageName[];
}

interface CLIOptions {
  outputPath: string;
  timeMs: number;
  warmupTimeMs: number;
  packages: PackageName[];
  includeInteractive: boolean;
  filter?: string;
  caseKeys?: ReadonlySet<string>;
}

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repositoryDir = resolve(scriptDir, '../..');

const BENCH_BMS_TEXT = [
  '#TITLE Tinybench Benchmark',
  '#ARTIST Be-Music Dev Team',
  '#BPM 130',
  '#BPM01 180',
  '#STOP01 96',
  '#WAV01 missing01.wav',
  '#WAV02 missing02.wav',
  '#WAVAA missingAA.wav',
  '#LNTYPE 1',
  '#LNOBJ AA',
  '#RANDOM 2',
  '#IF 1',
  '#00111:0100',
  '#ELSE',
  '#00111:0001',
  '#ENDIF',
  '#ENDRANDOM',
  '#00101:0102',
  '#00103:7F00',
  '#00108:0100',
  '#00109:0100',
  '#00111:0100',
  '#00131:0100',
  '#001D1:0100',
  '#00151:0101',
  '#00211:00AA',
  '',
].join('\n');

const BENCH_BMSON_TEXT = JSON.stringify(
  {
    version: '1.0.0',
    info: {
      title: 'Tinybench BMSON',
      artist: 'be-music',
      init_bpm: 130,
      mode_hint: 'beat-7k',
      resolution: 240,
      judge_rank: 100,
    },
    lines: [0, 960, 1920],
    bpm_events: [{ y: 480, bpm: 150 }],
    stop_events: [{ y: 960, duration: 96 }],
    sound_channels: [
      {
        name: 'missing01.wav',
        notes: [
          { x: 1, y: 0 },
          { x: 0, y: 240 },
          { x: 1, y: 480, l: 120 },
        ],
      },
      {
        name: 'missing02.wav',
        notes: [{ x: 2, y: 720 }],
      },
    ],
    bga: {
      bga_header: [{ id: 1, name: 'missing.bmp' }],
      bga_events: [{ y: 0, id: 1 }],
      layer_events: [],
      poor_events: [],
    },
  },
  null,
  2,
);

function createCLIDefaults(overrides: ExportsBenchmarkCLIOverrides = {}): CLIDefaults {
  return {
    outputPath: overrides.defaultOutputPath ?? resolve(repositoryDir, 'tmp/bench/exports.json'),
    timeMs: 30,
    warmupTimeMs: 15,
    packages: [...(overrides.defaultPackages ?? PACKAGE_NAMES)],
  };
}

export async function runExportsBenchmark(options: CLIOptions): Promise<ExportsBenchmarkSnapshot> {
  const fixtures = await createBenchFixtures();
  const benchmarkCases = createBenchmarkCases();

  const exportedFunctionsByPackage = collectExportedFunctionsByPackage(options.packages);
  const exportedKeys = flattenExportedKeys(exportedFunctionsByPackage);

  if (!options.filter && !options.caseKeys) {
    validateCaseCoverage(exportedKeys, benchmarkCases, options.packages);
  }

  const skipped: Record<string, string> = {};
  const ioBound: string[] = [];
  const revisions: Record<string, number> = {};
  const results: Record<string, BenchmarkTaskStats> = {};
  let filteredOutCount = 0;

  for (const packageName of options.packages) {
    const exports = exportedFunctionsByPackage[packageName];
    for (const exportName of exports) {
      const key = `${packageName}.${exportName}`;
      if (!isFilterMatch(key, options.filter) || (options.caseKeys !== undefined && !options.caseKeys.has(key))) {
        filteredOutCount += 1;
        continue;
      }

      const benchmarkCase = benchmarkCases.get(key);
      if (!benchmarkCase) {
        throw new Error(`Missing benchmark case: ${key}`);
      }

      if (benchmarkCase.interactive && !options.includeInteractive) {
        skipped[key] = 'Interactive function is skipped by default. Pass --include-interactive to benchmark it.';
        continue;
      }

      process.stdout.write(`[bench] ${key}\n`);
      const taskStats = await runBenchmarkCase(key, benchmarkCase, fixtures, options);
      results[key] = taskStats;
      if (benchmarkCase.ioBound) ioBound.push(key);
      if (benchmarkCase.revision !== undefined) revisions[key] = benchmarkCase.revision;
    }
  }

  const snapshot: ExportsBenchmarkSnapshot = {
    schemaVersion: 0,
    createdAt: new Date().toISOString(),
    gitSha: resolveSnapshotGitSha(),
    nodeVersion: process.version,
    platform: process.platform,
    options: {
      timeMs: options.timeMs,
      warmupTimeMs: options.warmupTimeMs,
      packages: [...options.packages],
      includeInteractive: options.includeInteractive,
      filter: options.filter,
      caseKeys: options.caseKeys === undefined ? undefined : [...options.caseKeys],
    },
    exports: exportedFunctionsByPackage,
    totals: {
      exported: exportedKeys.length,
      benchmarked: Object.keys(results).length,
      skipped: Object.keys(skipped).length,
      filteredOut: filteredOutCount,
    },
    skipped,
    ioBound,
    revisions,
    results,
  };

  await mkdir(dirname(options.outputPath), { recursive: true });
  await writeFile(options.outputPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');

  printSummary(snapshot, options.outputPath);
  return snapshot;
}

export async function runExportsBenchmarkCLI(
  args: readonly string[] = process.argv.slice(2),
  overrides: ExportsBenchmarkCLIOverrides = {},
): Promise<ExportsBenchmarkSnapshot> {
  const options = parseArgs([...args], createCLIDefaults(overrides));
  return runExportsBenchmark(options);
}

async function main(): Promise<void> {
  await runExportsBenchmarkCLI();
}

function resolveSnapshotGitSha(): string | undefined {
  const envSha = process.env.BENCH_GIT_SHA?.trim();
  if (envSha) {
    return envSha;
  }

  try {
    const gitSha = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: repositoryDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return gitSha || undefined;
  } catch {
    const githubSha = process.env.GITHUB_SHA?.trim();
    return githubSha || undefined;
  }
}

function createBenchmarkCases(): Map<string, BenchmarkCaseDefinition> {
  const cases = new Map<string, BenchmarkCaseDefinition>();
  const define = (key: string, value: BenchmarkCaseDefinition): void => {
    if (cases.has(key)) {
      throw new Error(`Duplicated benchmark case: ${key}`);
    }
    cases.set(key, value);
  };

  registerAllExportsBenchmarkCases(define);

  return cases;
}

async function runBenchmarkCase(
  key: string,
  benchmarkCase: BenchmarkCaseDefinition,
  fixtures: BenchFixtures,
  options: CLIOptions,
): Promise<BenchmarkTaskStats> {
  const bench = new Bench({
    time: benchmarkCase.timeMs ?? options.timeMs,
    warmupTime: benchmarkCase.warmupTimeMs ?? options.warmupTimeMs,
  });

  // Batch fast calls into one timed sample, so a sample lasts well past the timer's resolution.
  const { iterations, isAsync } = await calibrateBatch(benchmarkCase, fixtures);
  bench.add(
    key,
    isAsync
      ? async () => {
          for (let index = 0; index < iterations; index += 1) await benchmarkCase.run(fixtures);
        }
      : () => {
          for (let index = 0; index < iterations; index += 1) void benchmarkCase.run(fixtures);
        },
  );
  if ((benchmarkCase.warmupTimeMs ?? options.warmupTimeMs) > 0) {
    const maybeWarmup = (bench as unknown as { warmup?: () => Promise<void> }).warmup;
    if (typeof maybeWarmup === 'function') {
      await maybeWarmup.call(bench);
    }
  }
  await bench.run();

  const result = bench.tasks[0]?.result;
  if (!result) {
    throw new Error(`Benchmark result is unavailable: ${key}`);
  }
  const converted = scaleBatchedStats(convertTaskResult(result), iterations);
  if (resolveComparisonHz(converted) > 0 && converted.sampleCount > 0 && Number.isFinite(converted.meanMs)) {
    return converted;
  }
  return runSingleIterationFallback(benchmarkCase, fixtures);
}

/**
 * Finds how many calls to batch per sample: times growing batches until one lasts TARGET_SAMPLE_MS (or the cap is
 * reached), then sizes the batch from the per-call time. Also tells whether the case returns a promise, which the
 * batch must await call by call.
 */
async function calibrateBatch(
  benchmarkCase: BenchmarkCaseDefinition,
  fixtures: BenchFixtures,
): Promise<{ iterations: number; isAsync: boolean }> {
  const first = benchmarkCase.run(fixtures);
  const isAsync = first instanceof Promise;
  if (isAsync) await first;
  let count = 1;
  for (;;) {
    const startedAt = performance.now();
    for (let index = 0; index < count; index += 1) {
      if (isAsync) await benchmarkCase.run(fixtures);
      else void benchmarkCase.run(fixtures);
    }
    const elapsedMs = performance.now() - startedAt;
    if (elapsedMs >= TARGET_SAMPLE_MS || count >= MAX_ITERATIONS_PER_SAMPLE) {
      return { iterations: resolveIterationsPerSample(elapsedMs / count), isAsync };
    }
    count = Math.min(MAX_ITERATIONS_PER_SAMPLE, count * 4);
  }
}

async function runSingleIterationFallback(
  benchmarkCase: BenchmarkCaseDefinition,
  fixtures: BenchFixtures,
): Promise<BenchmarkTaskStats> {
  const startedAt = performance.now();
  await benchmarkCase.run(fixtures);
  return createSingleIterationStats(performance.now() - startedAt);
}

async function createBenchFixtures(): Promise<BenchFixtures> {
  const tmpDir = resolve(repositoryDir, 'tmp/bench/exports-runtime');
  await rm(tmpDir, { recursive: true, force: true });
  await mkdir(tmpDir, { recursive: true });

  const bmsPath = resolve(tmpDir, 'bench.bms');
  const bmsonPath = resolve(tmpDir, 'bench.bmson');
  const jsonPath = resolve(tmpDir, 'bench.json');
  const editorSavePath = resolve(tmpDir, 'editor-saved.json');
  const editorExportBMSPath = resolve(tmpDir, 'editor-export.bms');
  const editorExportBmsonPath = resolve(tmpDir, 'editor-export.bmson');
  const audioOutputPath = resolve(tmpDir, 'rendered-audio.wav');
  const renderOutputPath = resolve(tmpDir, 'rendered-chart.wav');

  const sampleBmsJSON = parserAPI.parseBMS(BENCH_BMS_TEXT);
  const sampleBmsonJSON = parserAPI.parseBmson(BENCH_BMSON_TEXT);
  const jsonText = JSON.stringify(sampleBmsJSON, null, 2);
  const sampleJsonIR = parserAPI.parseChart(jsonText, 'json');
  const controlFlowJSON = parserAPI.parseBMS(BENCH_BMS_TEXT);
  const emptyBmsJSON = jsonAPI.createEmptyJSON('bms');
  const largeControlFlowJSON = parserAPI.parseBMS(LARGE_BMS_TEXT);

  await writeFile(bmsPath, BENCH_BMS_TEXT, 'utf8');
  await writeFile(bmsonPath, BENCH_BMSON_TEXT, 'utf8');
  await writeFile(jsonPath, `${jsonText}\n`, 'utf8');

  if (sampleBmsJSON.events.length < 2) {
    throw new Error('Benchmark fixture must contain at least two events.');
  }
  const [eventA, eventB] = sampleBmsJSON.events;

  const fractionItems = Array.from({ length: 512 }, (_value, index) => ({ value: index * 2 }));
  const fractionValues = fractionItems.map((item) => item.value);

  const sampleRenderResult = createRenderResult([0, 0.2, -0.2, 0.1], [0, -0.1, 0.1, -0.05], 44_100);

  return {
    tmpDir,
    bmsText: BENCH_BMS_TEXT,
    bmsonText: BENCH_BMSON_TEXT,
    jsonText,
    bmsBuffer: Buffer.from(BENCH_BMS_TEXT, 'utf8'),
    sampleBmsJSON,
    sampleBmsonJSON,
    sampleJsonIR,
    controlFlowJSON,
    emptyBmsJSON,
    largeBMSText: LARGE_BMS_TEXT,
    largeBMSBuffer: Buffer.from(LARGE_BMS_TEXT, 'utf8'),
    largeBmsonText: LARGE_BMSON_TEXT,
    largeControlFlowJSON,
    largeBmsJSON: parserAPI.resolveBMSControlFlow(largeControlFlowJSON, { random: () => 0.25 }),
    largeBmsonJSON: parserAPI.parseBmson(LARGE_BMSON_TEXT),
    eventA,
    eventB,
    fractionItems,
    fractionValues,
    sampleRenderResult,
    paths: {
      bmsPath,
      bmsonPath,
      jsonPath,
      editorSavePath,
      editorExportBMSPath,
      editorExportBmsonPath,
      audioOutputPath,
      renderOutputPath,
    },
  };
}

function createRenderResult(leftValues: number[], rightValues: number[], sampleRate: number): RenderResult {
  const left = Float32Array.from(leftValues);
  const right = Float32Array.from(rightValues);
  let peak = 0;
  for (let index = 0; index < left.length; index += 1) {
    peak = Math.max(peak, Math.abs(left[index]), Math.abs(right[index] ?? 0));
  }
  return {
    sampleRate,
    left,
    right,
    durationSeconds: left.length / sampleRate,
    peak,
  };
}

function collectExportedFunctionsByPackage(selectedPackages: readonly PackageName[]): Record<PackageName, string[]> {
  const output = {} as Record<PackageName, string[]>;
  for (const packageName of selectedPackages) {
    const entries = Object.entries(PACKAGE_DEFINITIONS[packageName].module)
      .filter(([, value]) => typeof value === 'function')
      .map(([key]) => key)
      .sort((left, right) => left.localeCompare(right));
    output[packageName] = entries;
  }
  return output;
}

function flattenExportedKeys(exportsByPackage: Record<PackageName, string[]>): string[] {
  const keys: string[] = [];
  for (const packageName of Object.keys(exportsByPackage) as PackageName[]) {
    for (const exportName of exportsByPackage[packageName]) {
      keys.push(`${packageName}.${exportName}`);
    }
  }
  return keys;
}

function validateCaseCoverage(
  exportedKeys: string[],
  cases: Map<string, BenchmarkCaseDefinition>,
  selectedPackages: readonly PackageName[],
): void {
  const selectedPrefixSet = new Set(selectedPackages.map((packageName) => `${packageName}.`));
  const missingCases = exportedKeys.filter((key) => !cases.has(key));
  const staleCases = [...cases.keys()].filter(
    (key) => !exportedKeys.includes(key) && [...selectedPrefixSet].some((prefix) => key.startsWith(prefix)),
  );

  if (missingCases.length === 0 && staleCases.length === 0) {
    return;
  }

  const lines: string[] = [];
  if (missingCases.length > 0) {
    lines.push('Missing benchmark cases:');
    for (const key of missingCases) {
      lines.push(`  - ${key}`);
    }
  }
  if (staleCases.length > 0) {
    if (lines.length > 0) {
      lines.push('');
    }
    lines.push('Stale benchmark cases (no longer exported):');
    for (const key of staleCases) {
      lines.push(`  - ${key}`);
    }
  }

  throw new Error(lines.join('\n'));
}

function isFilterMatch(key: string, filter: string | undefined): boolean {
  if (!filter || filter.length === 0) {
    return true;
  }
  return key.toLowerCase().includes(filter.toLowerCase());
}

function parseArgs(args: string[], defaults: CLIDefaults): CLIOptions {
  const options: CLIOptions = {
    outputPath: defaults.outputPath,
    timeMs: defaults.timeMs,
    warmupTimeMs: defaults.warmupTimeMs,
    packages: [...defaults.packages],
    includeInteractive: false,
    filter: undefined,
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

    if (token === '--time') {
      options.timeMs = parsePositiveCLINumber(args[index + 1], '--time');
      index += 1;
      continue;
    }

    if (token === '--warmup-time') {
      options.warmupTimeMs = parseNonNegativeCLINumber(args[index + 1], '--warmup-time');
      index += 1;
      continue;
    }

    if (token === '--packages') {
      options.packages = parsePackageNames(resolveCLIValue(args[index + 1], '--packages'));
      index += 1;
      continue;
    }

    if (token === '--include-interactive') {
      options.includeInteractive = true;
      continue;
    }

    if (token === '--filter') {
      options.filter = resolveCLIValue(args[index + 1], '--filter');
      index += 1;
      continue;
    }

    if (token === '--case-keys') {
      const keys = resolveCLIValue(args[index + 1], '--case-keys')
        .split(',')
        .map((key) => key.trim())
        .filter(Boolean);
      if (keys.length === 0) throw new Error('--case-keys must include at least one benchmark key');
      options.caseKeys = new Set(keys);
      index += 1;
      continue;
    }

    throw new Error(`Unknown option: ${token}`);
  }

  return options;
}

function printUsage(defaults: CLIDefaults): void {
  const lines = [
    'Usage: pnpm run bench [options]',
    '',
    'Essential options:',
    `  --output <path>          Output snapshot path (default: ${defaults.outputPath})`,
    `  --time <ms>             tinybench time per case in ms (default: ${defaults.timeMs})`,
    `  --warmup-time <ms>      tinybench warmup time per case in ms (default: ${defaults.warmupTimeMs})`,
    `  --packages <list>       Comma-separated package names (default: ${defaults.packages.join(',')})`,
    '',
    'Advanced options:',
    '  --filter <text>         Run only matching <package>.<export> keys',
    '  --case-keys <list>      Run only these exact comma-separated benchmark keys',
    '  --include-interactive   Include interactive APIs (player.autoPlay/manualPlay)',
    '',
    'Developer options:',
    '  -h, --help              Show this help',
  ];
  process.stdout.write(`${lines.join('\n')}\n`);
}

function parsePackageNames(value: string): PackageName[] {
  const entries = value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (entries.length === 0) {
    throw new Error('--packages must include at least one package name');
  }
  const normalized: PackageName[] = [];
  for (const entry of entries) {
    if (!PACKAGE_NAMES.includes(entry as PackageName)) {
      throw new Error(`Unknown package in --packages: ${entry}`);
    }
    const packageName = entry as PackageName;
    if (!normalized.includes(packageName)) {
      normalized.push(packageName);
    }
  }
  return normalized;
}

function printSummary(snapshot: ExportsBenchmarkSnapshot, outputPath: string): void {
  const benchmarkedKeys = Object.keys(snapshot.results).sort((left, right) => left.localeCompare(right));
  process.stdout.write('\nExports benchmark summary\n');
  process.stdout.write(`Output      : ${outputPath}\n`);
  process.stdout.write(`Packages    : ${snapshot.options.packages.join(', ')}\n`);
  process.stdout.write(`Exported    : ${snapshot.totals.exported}\n`);
  process.stdout.write(`Benchmarked : ${snapshot.totals.benchmarked}\n`);
  process.stdout.write(`Skipped     : ${snapshot.totals.skipped}\n`);
  process.stdout.write(`Filtered out: ${snapshot.totals.filteredOut}\n`);

  if (benchmarkedKeys.length > 0) {
    const topSlow = benchmarkedKeys
      .map((key) => ({ key, hz: resolveComparisonHz(snapshot.results[key]) }))
      .sort((left, right) => left.hz - right.hz)
      .slice(0, 5);

    process.stdout.write('\nSlowest 5 (median ops/s)\n');
    for (const row of topSlow) {
      process.stdout.write(`  ${row.key.padEnd(48)} ${row.hz.toFixed(2)}\n`);
    }
  }

  const skippedKeys = Object.keys(snapshot.skipped).sort((left, right) => left.localeCompare(right));
  if (skippedKeys.length > 0) {
    process.stdout.write('\nSkipped cases\n');
    for (const key of skippedKeys) {
      process.stdout.write(`  ${key}: ${snapshot.skipped[key]}\n`);
    }
  }
}

runCLIMain(import.meta.url, main);
