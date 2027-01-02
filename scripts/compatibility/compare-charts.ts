import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { resolveChart, type ResolvedChart } from '@be-music/chart-model';
import { parseChartFile } from '@be-music/chart-parser';
import { resolvePlayChart } from '@be-music/player-engine';
import type { ChartDifference, DifferenceKind } from './chart-diff.ts';

/** The differences of one kind a chart lists in the report; the counts are complete. */
const EXAMPLES_PER_KIND = 3;

interface ChartReport {
  path: string;
  error?: { reference?: string; beMusic?: string };
  counts: Partial<Record<DifferenceKind, number>>;
  examples: ChartDifference[];
}

/** What a reference answers for the chart at `index`. */
export type ReferenceAnswer<Reading> = { index: number; error: string } | { index: number; reading: Reading };

export interface ChartComparison<Reading> {
  /** The chart files the reference reads, by lowercase extension. */
  extensions: readonly string[];
  /** Describes the build of the reference in the report. */
  reference: () => Promise<unknown>;
  /** Reads every chart with the reference, in any order. */
  read: (paths: readonly string[]) => AsyncIterable<ReferenceAnswer<Reading>>;
  /** Compares one chart as Be-Music resolves it. Every `#RANDOM` has drawn 1. */
  diff: (reading: Reading, chart: ResolvedChart) => ChartDifference[];
}

/** The options both commands share besides the one that names the reference. */
export function parseComparisonArgs(
  reference: string,
  preset: string | undefined,
  output: string,
  usage: string,
): { reference: string; output: string; limit?: number; folders: string[] } {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { [reference]: { type: 'string' }, output: { type: 'string' }, limit: { type: 'string' } },
  });
  const given = (values as Record<string, string | undefined>)[reference] ?? preset;
  if (given === undefined || positionals.length === 0) {
    console.error(`Usage: ${usage}`);
    process.exit(2);
  }
  return {
    reference: given,
    output: resolve(values.output ?? output),
    limit: values.limit === undefined ? undefined : Number(values.limit),
    folders: positionals,
  };
}

/** Compares every chart under `folders` and writes the report to `output`. */
export async function compareCharts<Reading>(
  comparison: ChartComparison<Reading>,
  { folders, output, limit }: { folders: readonly string[]; output: string; limit?: number },
): Promise<void> {
  const files = (await collectCharts(folders, comparison.extensions)).slice(0, limit);
  console.log(`${files.length} different charts`);
  const reports: ChartReport[] = [];
  for await (const answer of comparison.read(files)) {
    reports.push(await compareChart(files[answer.index]!, answer, comparison.diff));
  }
  if (reports.length !== files.length) throw new Error(`The reference answered for ${reports.length} charts only`);
  reports.sort((left, right) => (left.path < right.path ? -1 : 1));
  await writeReport(reports, await comparison.reference(), output);
}

/** The charts under `folders`, one path for each content: packs often hold copies of a chart. */
async function collectCharts(folders: readonly string[], extensions: readonly string[]): Promise<string[]> {
  const seen = new Set<string>();
  const charts: string[] = [];
  for (const folder of folders) {
    const entries = await readdir(folder, { recursive: true, withFileTypes: true });
    const paths = entries
      .filter((entry) => entry.isFile() && extensions.includes(extname(entry.name).toLowerCase()))
      // macOS writes `._name` files next to the real ones on some disks.
      .filter((entry) => !entry.name.startsWith('._'))
      .map((entry) => resolve(join(entry.parentPath, entry.name)))
      .sort();
    for (const path of paths) {
      const hash = createHash('sha256').update(extname(path).toLowerCase());
      for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
      const key = hash.digest('hex');
      if (!seen.has(key)) charts.push(path);
      seen.add(key);
    }
  }
  return charts;
}

async function compareChart<Reading>(
  path: string,
  answer: ReferenceAnswer<Reading>,
  diff: ChartComparison<Reading>['diff'],
): Promise<ChartReport> {
  let own: ResolvedChart | undefined;
  let beMusic: string | undefined;
  try {
    const { chart, randomDraws } = resolvePlayChart(await parseChartFile(path), { random: () => 0 });
    own = resolveChart(chart, { chartPath: path, randomDraws });
  } catch (error) {
    beMusic = String(error);
  }
  if ('error' in answer || own === undefined) {
    return {
      path,
      error: { reference: 'error' in answer ? answer.error : undefined, beMusic },
      counts: {},
      examples: [],
    };
  }
  const counts: ChartReport['counts'] = {};
  const examples: ChartDifference[] = [];
  for (const difference of diff(answer.reading, own)) {
    const count = (counts[difference.kind] = (counts[difference.kind] ?? 0) + 1);
    if (count <= EXAMPLES_PER_KIND) examples.push(difference);
  }
  return { path, counts, examples };
}

async function writeReport(charts: readonly ChartReport[], reference: unknown, output: string): Promise<void> {
  const failed = charts.filter((chart) => chart.error !== undefined);
  const different = charts.filter((chart) => chart.examples.length > 0);
  const kinds: Record<string, { charts: number; differences: number }> = {};
  for (const chart of different)
    for (const [kind, count] of Object.entries(chart.counts)) {
      const total = (kinds[kind] ??= { charts: 0, differences: 0 });
      total.charts += 1;
      total.differences += count;
    }
  const summary = {
    charts: charts.length,
    equal: charts.length - failed.length - different.length,
    different: different.length,
    failed: failed.length,
    kinds,
  };
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify({ reference, summary, different, failed }, null, 2)}\n`);
  console.log(`${summary.equal} equal, ${summary.different} different, ${summary.failed} not read by a side`);
  console.table(kinds);
  console.log(`Report: ${output}`);
}
