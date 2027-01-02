// Runs in the conversion Container (Dockerfile), bundled into analyze-chart.mjs by scripts/build-container.ts:
//
//   node analyze-chart.mjs < <input>
//
// Analyzes one chart too large for the Worker (src/scan/large-chart.ts describes the input) and prints the analysis as
// JSON.

import { readFileSync } from 'node:fs';
import { analyzeLargeChart } from '../src/scan/large-chart.ts';

process.stdout.write(JSON.stringify(analyzeLargeChart(readFileSync(0))));
