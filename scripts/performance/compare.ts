/** Sets two runs of the browser harness side by side: `node scripts/performance/compare.ts <before> <after>`. */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { formatCaptures, type CaptureSummary } from './measure.ts';

const [before, after] = process.argv.slice(2);
if (before === undefined || after === undefined) {
  throw new Error('usage: node scripts/performance/compare.ts <before directory> <after directory>');
}

async function captures(directory: string): Promise<CaptureSummary[]> {
  const { summaries } = JSON.parse(await readFile(join(directory, 'summary.json'), 'utf8')) as {
    summaries: CaptureSummary[];
  };
  return summaries;
}

console.log(formatCaptures(await captures(after), await captures(before)));
