/** An entry's chart, by the file hashes plays have reported: the SHA-256 first, then the MD5. */
export const ENTRY_CHART = `coalesce(
  (select a.chart_fingerprint from chart_alias a where a.kind = 'sha256' and a.hash = e.sha256),
  (select a.chart_fingerprint from chart_alias a where a.kind = 'md5' and a.hash = e.md5))`;
