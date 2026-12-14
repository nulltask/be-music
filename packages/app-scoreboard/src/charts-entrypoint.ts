import type {
  ChartHash,
  ScoreboardChartSummary,
  ScoreboardChartset,
  ScoreboardChartsAPI,
} from '@be-music/registry-schema';
import { WorkerEntrypoint } from 'cloudflare:workers';
import { chartFingerprintsByHash } from './chart-hashes.ts';
import type { Env } from './env.ts';
import { listedChartSummaries, listedChartsets } from './registry-reads.ts';

/**
 * What the Registry asks the Scoreboard over a service binding (ADR 0055): the chart fingerprints of charts it does
 * not host, by file hash, so a Course over them shares the Scoreboard's rankings (docs/registry-spec.md section 3.7);
 * and, for its public pages, the work each chart is filed under and how many have played it. No public route reaches
 * it, and it answers only what the Scoreboard's own pages already make public.
 */
export class ScoreboardCharts extends WorkerEntrypoint<Env> implements ScoreboardChartsAPI {
  async chartFingerprints(hashes: ChartHash[]): Promise<Record<string, string[]>> {
    return chartFingerprintsByHash(this.env.DB, Array.isArray(hashes) ? hashes : []);
  }

  async chartsets(fingerprints: string[]): Promise<Record<string, ScoreboardChartset>> {
    return listedChartsets(this.env.DB, fingerprints);
  }

  async chartSummaries(fingerprints: string[]): Promise<Record<string, ScoreboardChartSummary>> {
    return listedChartSummaries(this.env.DB, fingerprints);
  }
}
