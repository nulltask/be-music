import { readFile, writeFile } from 'node:fs/promises';
import { resolveCLIPath } from '@be-music/shared-utils/cli-path';
import { parseChart, parseChartFile } from './index.ts';
import { parseArgs, usage } from './cli-args.ts';

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(usage());
    return;
  }
  if (!args.input) {
    process.stdout.write(usage());
    process.exitCode = 1;
    return;
  }

  const inputPath = resolveCLIPath(args.input);
  const json = await parseChartFile(inputPath).catch(async () => {
    const content = await readFile(inputPath, 'utf8');
    return parseChart(content, args.formatHint);
  });

  const output = JSON.stringify(json, null, 2);
  if (!args.output) {
    process.stdout.write(`${output}\n`);
    return;
  }

  const outputPath = resolveCLIPath(args.output);
  await writeFile(outputPath, output, 'utf8');
  process.stdout.write(`Wrote parsed JSON to ${outputPath}\n`);
}

void main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
