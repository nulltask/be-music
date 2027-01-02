import type { BMSReleaseManifestV0 } from '@be-music/registry-schema';
import { sha256HexOfBytes } from '@be-music/shared-utils/hash';
import { addOnAssetLookup } from './add-on-assets.ts';
import { analyzeChartFile, caseInsensitiveLookup, type ChartAnalysis } from './analyze.ts';
import { chartFormatOf } from './chart-format.ts';

/**
 * The analysis of a chart the Worker does not read itself (`chartPathsForContainer`): parsed, a chart of tens of
 * megabytes takes more than a Worker's 128 MB. The video Container runs the same analysis on it
 * (`container/analyze-chart.ts`). Its input is one stream: a line of JSON (`LargeChartHeader`), then the chart's bytes.
 * The answer is the analysis as JSON.
 */
export interface LargeChartHeader {
  chart: { path: string; size: number; sha256: string };
  /** The paths of the draft's files, which the chart's sounds and images resolve against. */
  paths: readonly string[];
  /** For an add-on, the manifest of the main BMS whose assets it may use. */
  base?: Pick<BMSReleaseManifestV0, 'profiles'>;
}

/** A large chart to analyze, and where the Durable Object reads it from. */
export interface LargeChartRequest extends LargeChartHeader {
  source: { bucket: 'staging' | 'artifacts'; key: string };
}

/** The line that comes before the chart's bytes. */
export function largeChartHeaderLine({ chart, paths, base }: LargeChartHeader): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(`${JSON.stringify({ chart, paths, ...(base === undefined ? {} : { base }) })}\n`);
}

/** Analyzes the chart of `input`, a header line and the chart's bytes. Throws when the bytes are not the listed ones. */
export function analyzeLargeChart(input: Uint8Array): ChartAnalysis {
  const end = input.indexOf(0x0a);
  if (end < 0) throw new Error('The input has no header line.');
  const { chart, paths, base } = JSON.parse(new TextDecoder().decode(input.subarray(0, end))) as LargeChartHeader;
  const bytes = input.subarray(end + 1);
  if (bytes.length !== chart.size) throw new Error(`${chart.path} is ${bytes.length} bytes, not ${chart.size}.`);
  if (sha256HexOfBytes(bytes) !== chart.sha256) {
    throw new Error(`The bytes read for ${chart.path} do not match its SHA-256.`);
  }
  const format = chartFormatOf(chart.path);
  if (format === undefined) throw new Error(`${chart.path} is not a chart the Registry reads.`);
  const own = caseInsensitiveLookup(paths);
  const inherited = base === undefined ? undefined : addOnAssetLookup(base);
  return analyzeChartFile(chart, format, bytes, (path) => own(path) ?? inherited?.lookup(path));
}
