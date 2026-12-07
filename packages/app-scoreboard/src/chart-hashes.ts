/** A chart file hash, as Registry Course stages and difficulty table entries name charts. */
export interface ChartHash {
  kind: 'sha256' | 'md5';
  hash: string;
}

/** The most hashes one lookup answers: a Course's or a table page's worth. */
export const MAX_CHART_HASHES = 1000;

const HEX = { sha256: /^[0-9a-f]{64}$/, md5: /^[0-9a-f]{32}$/ } as const;

/**
 * The chart fingerprints the Scoreboard's file-hash aliases (`chart_alias`) know each hash by, keyed `sha256:<hex>` or
 * `md5:<hex>`; a hash no play has reported is left out. The Registry asks this for Course stages whose charts it does
 * not host (docs/registry-spec.md section 3.7). Malformed hashes and those past {@link MAX_CHART_HASHES} are ignored.
 */
export async function chartFingerprintsByHash(
  db: D1Database,
  hashes: readonly ChartHash[],
): Promise<Record<string, string[]>> {
  const valid = hashes
    .filter((hash) => (hash.kind === 'sha256' || hash.kind === 'md5') && HEX[hash.kind].test(hash.hash))
    .slice(0, MAX_CHART_HASHES);
  if (valid.length === 0) return {};
  const rows = await db
    .prepare(
      `select a.kind, a.hash, a.chart_fingerprint from chart_alias a
       join json_each(?) j on a.kind = json_extract(j.value, '$.kind') and a.hash = json_extract(j.value, '$.hash')
       order by a.kind, a.hash, a.chart_fingerprint`,
    )
    .bind(JSON.stringify(valid))
    .all<{ kind: string; hash: string; chart_fingerprint: string }>();
  const found: Record<string, string[]> = {};
  for (const row of rows.results) (found[`${row.kind}:${row.hash}`] ??= []).push(row.chart_fingerprint);
  return found;
}
