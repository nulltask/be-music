import { bindingHashes, chartHashKey } from '@be-music/registry-schema';
import type { Row } from './db/rows.ts';

export type { ChartHash } from '@be-music/registry-schema';

/**
 * The chart fingerprints the Scoreboard's confirmed chart files (`confirmed_chart_file`) know each hash by, keyed
 * `sha256:<hex>` or `md5:<hex>`; a hash of no confirmed file is left out. The Registry asks this for Course stages whose
 * charts it does not host (docs/registry-spec.md section 3.7).
 */
export async function chartFingerprintsByHash(db: D1Database, hashes: unknown): Promise<Record<string, string[]>> {
  const valid = bindingHashes(hashes);
  if (valid.length === 0) return {};
  const rows = await db
    .prepare(
      `select a.kind, a.hash, a.chart_fingerprint from confirmed_chart_file a
       join json_each(?) j on a.kind = json_extract(j.value, '$.kind') and a.hash = json_extract(j.value, '$.hash')
       order by a.kind, a.hash, a.chart_fingerprint`,
    )
    .bind(JSON.stringify(valid))
    .all<Row<'confirmed_chart_file', 'kind' | 'hash' | 'chart_fingerprint'>>();
  const found: Record<string, string[]> = {};
  for (const row of rows.results) (found[chartHashKey(row)] ??= []).push(row.chart_fingerprint);
  return found;
}
