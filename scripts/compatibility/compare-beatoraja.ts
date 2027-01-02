import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { delimiter, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { diffCharts, readBeMusicChart, type ChartReading } from './chart-diff.ts';
import { compareCharts, parseComparisonArgs, type ReferenceAnswer } from './compare-charts.ts';

/**
 * Reads every chart of a folder with beatoraja's parser and with Be-Music, and reports where the two differ. See
 * README.md for what it needs and how to read the report.
 */

const args = parseComparisonArgs(
  'classpath',
  process.env.BEATORAJA_CLASSPATH,
  'tmp/compatibility/beatoraja-charts.json',
  'pnpm run compare:beatoraja --classpath <jbms-parser.jar:beatoraja.jar> <chart folder>...',
);
const classpath = args.reference;

await compareCharts(
  {
    extensions: ['.bms', '.bme', '.bml', '.pms', '.bmson'],
    reference: () =>
      Promise.all(classpath.split(delimiter).map(async (jar) => ({ jar, sha256: sha256(await readFile(jar)) }))),
    read: dumpCharts,
    diff: (reading, chart) => diffCharts(reading, readBeMusicChart(chart)),
  },
  args,
);

function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

async function* dumpCharts(paths: readonly string[]): AsyncGenerator<ReferenceAnswer<ChartReading>> {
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
  for await (const line of createInterface({ input: java.stdout })) {
    const { index, error, ...reading } = JSON.parse(line) as { index: number; error?: string } & ChartReading;
    yield error === undefined ? { index, reading } : { index, error };
  }
  const code = await exit;
  if (code !== 0) throw new Error(`java ended with ${code}:\n${errors}`);
}
