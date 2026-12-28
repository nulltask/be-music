import { chartHashKey, type ChartHash } from '@be-music/registry-schema';
import type { ProblemIssue } from '../http/problem.ts';
import type { TableEntry } from './format.ts';

/** An entry with the fingerprint of its chart, where the chart is known. */
export type CheckedTableEntry = TableEntry & { chartFingerprint?: string };

/** What a listed Release an entry may link holds: each chart's hashes and the Release's Track. */
export interface LinkableRelease {
  trackId: string;
  charts: { md5: string; sha256: string; fingerprint: string }[];
}

/** The hashes to look the entries' charts up by: those of the entries that link no Release. */
export function externalChartHashes(entries: readonly TableEntry[]): ChartHash[] {
  return entries.flatMap((entry): ChartHash[] =>
    entry.releaseId !== undefined
      ? []
      : [
          { kind: 'md5', hash: entry.md5 },
          ...(entry.sha256 === undefined ? [] : [{ kind: 'sha256' as const, hash: entry.sha256 }]),
        ],
  );
}

/**
 * The entries as they are kept, from what was read about them: `releases` holds the listed Releases they link by ID, and
 * `known` the chart fingerprints of each hash of {@link externalChartHashes}. Each linking a Release must name one of
 * that Release's charts, and gets its chart fingerprint (and its Track page as `url`, where `trackURL` is given and it
 * has none); any other gets the fingerprint its hashes are known by, if they are known by one alone.
 */
export function checkTableEntries(
  entries: readonly TableEntry[],
  releases: ReadonlyMap<string, LinkableRelease>,
  known: ReadonlyMap<string, ReadonlySet<string>>,
  trackURL?: (trackId: string) => string,
): { entries: CheckedTableEntry[]; issues: ProblemIssue[] } {
  const issues: ProblemIssue[] = [];
  const chartsByMD5 = new Map<LinkableRelease, Map<string, LinkableRelease['charts']>>();
  const chartOf = (release: LinkableRelease, entry: TableEntry) => {
    let byMD5 = chartsByMD5.get(release);
    if (byMD5 === undefined) {
      byMD5 = new Map();
      for (const chart of release.charts) {
        const charts = byMD5.get(chart.md5);
        if (charts === undefined) byMD5.set(chart.md5, [chart]);
        else charts.push(chart);
      }
      chartsByMD5.set(release, byMD5);
    }
    return byMD5.get(entry.md5)?.find((chart) => entry.sha256 === undefined || chart.sha256 === entry.sha256);
  };
  const checked = entries.map((entry, index): CheckedTableEntry => {
    if (entry.releaseId === undefined) {
      const fingerprints = [
        ...(entry.sha256 === undefined ? [] : [known.get(chartHashKey({ kind: 'sha256', hash: entry.sha256 }))]),
        known.get(chartHashKey({ kind: 'md5', hash: entry.md5 })),
      ].find((set) => set !== undefined && set.size === 1);
      return { ...entry, ...(fingerprints === undefined ? {} : { chartFingerprint: [...fingerprints][0]! }) };
    }
    const release = releases.get(entry.releaseId);
    const chart = release === undefined ? undefined : chartOf(release, entry);
    if (release === undefined || chart === undefined) {
      issues.push({
        path: `entries.${index}`,
        message:
          release === undefined
            ? 'The Release is not published publicly.'
            : 'The Release delivers no chart with these hashes.',
      });
      return entry;
    }
    return {
      ...entry,
      sha256: chart.sha256,
      ...(trackURL !== undefined && entry.url === undefined ? { url: trackURL(release.trackId) } : {}),
      chartFingerprint: chart.fingerprint,
    };
  });
  return { entries: checked, issues };
}
