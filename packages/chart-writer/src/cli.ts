import { readFile, writeFile } from 'node:fs/promises';
import { resolveCLIPath } from '@be-music/shared-utils/cli-path';
import { parseChart } from '@be-music/chart-parser/core';
import { stringifyBmson, stringifyBMS, type ChartExportDiagnostic } from './index.ts';
import { parseArgs, usage } from './cli-args.ts';

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(usage());
    return;
  }
  if (!args.input || !args.output) {
    process.stdout.write(usage());
    process.exitCode = 1;
    return;
  }

  const inputPath = resolveCLIPath(args.input);
  const outputPath = resolveCLIPath(args.output);

  const content = await readFile(inputPath, 'utf8');
  const json = parseChart(content, 'json');
  const output =
    args.format === 'bmson'
      ? stringifyBmson(json, { onDiagnostic: printLoss })
      : stringifyBMS(json, { charset: 'UTF-8', onDiagnostic: printLoss });

  await writeFile(outputPath, output, 'utf8');
  process.stdout.write(`Wrote ${args.format.toUpperCase()} to ${outputPath}\n`);
}

function printLoss({ code, message }: ChartExportDiagnostic): void {
  process.stderr.write(`Warning (${code}): ${message}\n`);
}

void main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
