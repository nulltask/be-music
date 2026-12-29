import type { RenderResult } from '@be-music/chart-audio-renderer';
import type { BeMusicEvent, BeMusicJSON } from '@be-music/chart-source';

export const PACKAGE_NAMES = [
  'shared-utils',
  'chart-source',
  'chart-model',
  'chart-parser',
  'chart-writer',
  'chart-editor',
  'audio-synth',
  'audio-sample',
  'service-avatar',
  'registry-schema',
  'chart-audio-renderer',
  'player-engine',
  'player-node-audio',
  'player-scene-model',
  'player-terminal',
  'skin-lr2',
  'skin-beatoraja',
  'player-skin-sdk',
  'player-browser',
  'player-ui',
  'player-ui-react',
  'player-ui-vue',
] as const;

export type PackageName = (typeof PACKAGE_NAMES)[number];

export interface ExportsBenchmarkCLIOverrides {
  defaultOutputPath?: string;
  defaultPackages?: readonly PackageName[];
}

export interface BenchmarkTaskStats {
  hz: number;
  medianHz: number;
  meanMs: number;
  p50Ms: number;
  p75Ms: number;
  p99Ms: number;
  minMs: number;
  maxMs: number;
  rmePercent: number;
  sampleCount: number;
  totalTimeMs: number;
  /**
   * Calls batched into one timed sample (the figures above are per call). Fast functions run many times per sample so
   * a sample lasts well past the timer's resolution; absent in snapshots from before batching, which means 1.
   */
  iterationsPerSample?: number;
  /** Median ops/s of each run an aggregated snapshot was made from, to show how much the runs disagree. */
  runMedianHz?: number[];
}

export interface ExportsBenchmarkSnapshot {
  /** Another version is not compared: the report then shows the head only (docs/versioning.md). */
  schemaVersion: 0;
  createdAt: string;
  gitSha?: string;
  nodeVersion: string;
  platform: string;
  aggregation?: {
    strategy: 'median';
    runCount: number;
  };
  options: {
    timeMs: number;
    warmupTimeMs: number;
    packages: PackageName[];
    includeInteractive: boolean;
    filter?: string;
    caseKeys?: string[];
  };
  exports: Record<PackageName, string[]>;
  totals: {
    exported: number;
    benchmarked: number;
    skipped: number;
    filteredOut: number;
  };
  skipped: Record<string, string>;
  /** Keys of the cases marked `ioBound`; absent in snapshots from before the mark. */
  ioBound?: string[];
  /** The {@link BenchmarkCaseDefinition.revision} of each case that has one. */
  revisions?: Record<string, number>;
  results: Record<string, BenchmarkTaskStats>;
}

export interface BenchmarkCaseDefinition {
  run: (fixtures: BenchFixtures) => void | Promise<void>;
  interactive?: boolean;
  /**
   * The case touches the filesystem (or spawns processes): its time follows the OS cache and the disk more than the
   * code, so reports list it apart and never call its change a regression or an improvement.
   */
  ioBound?: boolean;
  /**
   * Raise it (from 1, which goes without saying) when the case comes to measure other work under the same key: a larger
   * input, or one that takes another path through the function. A case whose revisions differ is not compared, so the
   * change of input is neither reported as a regression nor hides one.
   */
  revision?: number;
  timeMs?: number;
  warmupTimeMs?: number;
}

export type DefineBenchmarkCase = (key: string, value: BenchmarkCaseDefinition) => void;

export interface BenchmarkPackageDefinition {
  module: Record<string, unknown>;
  registerCases: (define: DefineBenchmarkCase) => void;
}

export interface BenchFixtures {
  tmpDir: string;
  bmsText: string;
  bmsonText: string;
  jsonText: string;
  bmsBuffer: Buffer;
  sampleBmsJSON: BeMusicJSON;
  sampleBmsonJSON: BeMusicJSON;
  sampleJsonIR: BeMusicJSON;
  controlFlowJSON: BeMusicJSON;
  emptyBmsJSON: BeMusicJSON;
  /**
   * A chart of a real size (`LARGE_CHART_SIZE` in `chart-fixtures.ts`), for every case whose cost grows with the chart.
   * On a handful of notes such a case measures its fixed cost, and a change of 1 µs there reads as a regression. Cases
   * share these objects, so none may change them.
   */
  largeBMSText: string;
  largeBMSBuffer: Buffer;
  largeBmsonText: string;
  /** The BMS chart as parsed, its `#RANDOM` blocks still undrawn. */
  largeControlFlowJSON: BeMusicJSON;
  /** The BMS chart as played: every `#RANDOM` drew 1. */
  largeBmsJSON: BeMusicJSON;
  largeBmsonJSON: BeMusicJSON;
  eventA: BeMusicEvent;
  eventB: BeMusicEvent;
  fractionItems: ReadonlyArray<{ value: number }>;
  fractionValues: ReadonlyArray<number>;
  sampleRenderResult: RenderResult;
  paths: {
    bmsPath: string;
    bmsonPath: string;
    jsonPath: string;
    editorSavePath: string;
    editorExportBMSPath: string;
    editorExportBmsonPath: string;
    audioOutputPath: string;
    renderOutputPath: string;
  };
}
