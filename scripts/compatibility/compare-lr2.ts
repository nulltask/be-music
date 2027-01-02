import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { diffCharts } from './chart-diff.ts';
import { compareCharts, parseComparisonArgs, type ReferenceAnswer } from './compare-charts.ts';
import { asLR2Counts, LR2_TOLERANCE, readOpenLR2Chart, type OpenLR2Dump } from './lr2-reading.ts';
import { buildOpenLR2Dump } from './openlr2.ts';

/**
 * Reads every chart of a folder with LR2's chart loader, as OpenLR2 reconstructs it, and with Be-Music, and reports
 * where the two differ. See README.md for what it needs and how to read the report.
 */

/** Charts one process of the program reads. */
const BATCH_SIZE = 50;

const args = parseComparisonArgs(
  'openlr2',
  process.env.OPENLR2_SOURCE,
  'tmp/compatibility/lr2-charts.json',
  'pnpm run compare:lr2 --openlr2 <folder of LR2f.cpp> <chart folder>...',
);
const source = resolve(args.reference);
const build = await mkdtemp(join(tmpdir(), 'be-music-openlr2-'));
try {
  const program = await buildOpenLR2Dump(source, build);
  await compareCharts(
    {
      extensions: ['.bms', '.bme', '.bml', '.pms'],
      reference: async () => ({
        source,
        sha256: createHash('sha256')
          .update(await readFile(join(source, 'LR2f.cpp')))
          .digest('hex'),
      }),
      read: (paths) => dumpCharts(program, paths),
      diff: (reading, chart) => diffCharts(readOpenLR2Chart(reading), asLR2Counts(chart), LR2_TOLERANCE),
    },
    args,
  );
} finally {
  await rm(build, { recursive: true, force: true });
}

/** Reads the charts in batches, as many at once as half the processors. */
async function* dumpCharts(program: string, paths: readonly string[]): AsyncGenerator<ReferenceAnswer<OpenLR2Dump>> {
  const running: Promise<ReferenceAnswer<OpenLR2Dump>[]>[] = [];
  let next = 0;
  const start = (): void => {
    if (next >= paths.length) return;
    running.push(dumpBatch(program, paths.slice(next, next + BATCH_SIZE), next));
    next += BATCH_SIZE;
  };
  for (let count = Math.max(1, Math.floor(availableParallelism() / 2)); count > 0; count -= 1) start();
  for (let batch = running.shift(); batch !== undefined; batch = running.shift()) {
    const answers = await batch;
    start();
    yield* answers;
  }
}

async function dumpBatch(
  program: string,
  paths: readonly string[],
  first: number,
): Promise<ReferenceAnswer<OpenLR2Dump>[]> {
  const child = spawn(program, [], { stdio: ['pipe', 'pipe', 'inherit'] });
  child.stdin.end(paths.map((path) => `${path}\n`).join(''));
  const chunks: Buffer[] = [];
  child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
  const code = await new Promise<number | null>((done, fail) => child.on('error', fail).on('close', done));
  if (code !== 0) throw new Error(`The OpenLR2 program ended with ${code}`);
  return Buffer.concat(chunks)
    .toString()
    .trimEnd()
    .split('\n')
    .map((line) => {
      const { index, error, ...reading } = JSON.parse(line) as { index: number; error?: string } & OpenLR2Dump;
      return error === undefined ? { index: first + index, reading } : { index: first + index, error };
    });
}
