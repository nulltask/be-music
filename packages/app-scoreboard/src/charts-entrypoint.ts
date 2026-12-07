import { WorkerEntrypoint } from 'cloudflare:workers';
import { chartFingerprintsByHash, type ChartHash } from './chart-hashes.ts';
import type { Env } from './env.ts';

/**
 * What the Registry asks the Scoreboard over a service binding (docs/registry-spec.md section 3.7): the chart
 * fingerprints of charts it does not host, by file hash, so a Course over them shares the Scoreboard's rankings. No
 * public route reaches it, and it answers only what plays have already made public as chart pages.
 */
export class ScoreboardCharts extends WorkerEntrypoint<Env> {
  async chartFingerprints(hashes: ChartHash[]): Promise<Record<string, string[]>> {
    return chartFingerprintsByHash(this.env.DB, Array.isArray(hashes) ? hashes : []);
  }
}
