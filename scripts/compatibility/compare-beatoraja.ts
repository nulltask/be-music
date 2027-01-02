import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { delimiter, extname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { resolveChart } from '@be-music/chart-model';
import { parseChartFile } from '@be-music/chart-parser';
import { resolvePlayChart } from '@be-music/player-engine';
import {
  diffCharts,
  readBeMusicChart,
  type ChartDifference,
  type ChartReading,
  type DifferenceKind,
} from './chart-diff.ts';

/**
 * Reads every chart of a folder with beatoraja's parser and with Be-Music, and reports where the two differ. See
 * README.md for what it needs and how to read the report.
 */

const CHART_EXTENSIONS = new Set(['.bms', '.bme', '.bml', '.pms', '.bmson']);
/** The differences of one kind a chart lists in the report; the counts are complete. */
const EXAMPLES_PER_KIND = 3;

interface ChartReport {
  path: string;
  error?: { beatoraja?: string; beMusic?: string };
  counts: Partial<Record<DifferenceKind, number>>;
  examples: ChartDifference[];
}

type DumpLine = { index: number; error: string } | ({ index: number; error?: undefined } & ChartReading);

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    classpath: { type: 'string', default: process.env.BEATORAJA_CLASSPATH },
    output: { type: 'string', default: 'tmp/compatibility/beatoraja-charts.json' },
    limit: { type: 'string' },
  },
});
if (values.classpath === undefined || positionals.length === 0) {
  console.error('Usage: pnpm run compare:beatoraja --classpath <jbms-parser.jar:beatoraja.jar> <chart folder>...');
  process.exit(2);
}

const files = (await collectCharts(positionals)).slice(
  0,
  values.limit === undefined ? undefined : Number(values.limit),
);
console.log(`${files.length} different charts`);
const reports: ChartReport[] = [];
for await (const dump of dumpCharts(files, values.classpath)) {
  reports.push(await compareChart(files[dump.index]!, dump));
}
if (reports.length !== files.length) throw new Error(`beatoraja's parser answered for ${reports.length} charts only`);
reports.sort((left, right) => (left.path < right.path ? -1 : 1));
await writeReport(reports, resolve(values.output));

/** The charts under `folders`, one path for each content: packs often hold copies of a chart. */
async function collectCharts(folders: readonly string[]): Promise<string[]> {
  const seen = new Set<string>();
  const charts: string[] = [];
  for (const folder of folders) {
    const entries = await readdir(folder, { recursive: true, withFileTypes: true });
    const paths = entries
      .filter((entry) => entry.isFile() && CHART_EXTENSIONS.has(extname(entry.name).toLowerCase()))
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

async function* dumpCharts(paths: readonly string[], classpath: string): AsyncGenerator<DumpLine> {
  const source = resolve(import.meta.dirname, 'DumpBeatorajaCharts.java');
  const threads = Math.max(1, Math.floor(availableParallelism() / 2));
  const java = spawn(
    'java',
    [
      '-Dfile.encoding=UTF-8',
      '-Dsun.jnu.encoding=UTF-8',
      '-cp',
      classpath
        .split(delimiter)
        .map((entry) => resolve(entry))
        .join(delimiter),
      source,
      String(threads),
    ],
    // The parser logs every oddity it meets.
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let errors = '';
  java.stderr.on('data', (chunk: Buffer) => (errors = (errors + chunk.toString()).slice(-4000)));
  const exit = new Promise<number | null>((done, fail) => java.on('error', fail).on('close', done));
  java.stdin.end(paths.join('\n'));
  for await (const line of createInterface({ input: java.stdout })) yield JSON.parse(line) as DumpLine;
  const code = await exit;
  if (code !== 0) throw new Error(`java ended with ${code}:\n${errors}`);
}

async function compareChart(path: string, dump: DumpLine): Promise<ChartReport> {
  let own: ChartReading | undefined;
  let beMusic: string | undefined;
  try {
    const { chart, randomDraws } = resolvePlayChart(await parseChartFile(path), { random: () => 0 });
    own = readBeMusicChart(resolveChart(chart, { chartPath: path, randomDraws }));
  } catch (error) {
    beMusic = String(error);
  }
  if (dump.error !== undefined || own === undefined) {
    return { path, error: { beatoraja: dump.error, beMusic }, counts: {}, examples: [] };
  }
  const counts: ChartReport['counts'] = {};
  const examples: ChartDifference[] = [];
  for (const difference of diffCharts(dump, own)) {
    const count = (counts[difference.kind] = (counts[difference.kind] ?? 0) + 1);
    if (count <= EXAMPLES_PER_KIND) examples.push(difference);
  }
  return { path, counts, examples };
}

async function writeReport(charts: readonly ChartReport[], output: string): Promise<void> {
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
  const jars = await Promise.all(
    values.classpath!.split(delimiter).map(async (jar) => ({
      jar,
      sha256: createHash('sha256')
        .update(await readFile(jar))
        .digest('hex'),
    })),
  );
  await mkdir(resolve(output, '..'), { recursive: true });
  await writeFile(output, `${JSON.stringify({ jars, summary, different, failed }, null, 2)}\n`);
  console.log(`${summary.equal} equal, ${summary.different} different, ${summary.failed} not read by a side`);
  console.table(kinds);
  console.log(`Report: ${output}`);
}
