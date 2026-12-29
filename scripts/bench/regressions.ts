import {
  loadExportsBenchmarkSnapshotOrUndefined,
  parsePositiveCLINumber,
  resolveCLIValue,
  runCLIMain,
} from './cli-utils.ts';
import { compareSnapshots } from './compare-results.ts';
import type { ExportsBenchmarkSnapshot } from './exports.types.ts';

interface Comparison {
  base: ExportsBenchmarkSnapshot;
  head: ExportsBenchmarkSnapshot;
}

/**
 * The least time a call must have lost for an issue. Below it a loss of any percentage goes unnoticed: a function called
 * a thousand times a frame then costs less than a millisecond more. The report still lists such a case.
 */
export const MIN_ISSUE_LOSS_MS = 0.001;

/** Select regressions with a measurement in every run on both sides that lost {@link MIN_ISSUE_LOSS_MS} or more. */
export function findBenchmarkRegressions({ base, head }: Comparison, threshold: number) {
  const runs = base.aggregation?.runCount;
  if (runs === undefined || runs < 2 || runs !== head.aggregation?.runCount) return [];
  const cutoff = 1 - threshold / 100;
  return compareSnapshots(base, head).filter(
    (row) =>
      row.significant &&
      !row.ioBound &&
      row.headHz <= row.baseHz * cutoff &&
      1000 / row.headHz - 1000 / row.baseHz >= MIN_ISSUE_LOSS_MS &&
      base.results[row.key]?.runMedianHz?.length === runs &&
      head.results[row.key]?.runMedianHz?.length === runs,
  );
}

/** Keep cases that exceed the threshold on both measurements of the same commits. */
export function confirmBenchmarkRegressions(initial: Comparison, repeat: Comparison, threshold: number) {
  if (
    !initial.base.gitSha ||
    !initial.head.gitSha ||
    initial.base.gitSha !== repeat.base.gitSha ||
    initial.head.gitSha !== repeat.head.gitSha
  ) {
    throw new Error('Confirmation must compare the same base and head commits.');
  }
  const repeated = new Map(findBenchmarkRegressions(repeat, threshold).map((row) => [row.key, row]));
  return findBenchmarkRegressions(initial, threshold)
    .flatMap((row) => {
      const confirmation = repeated.get(row.key);
      return confirmation ? [{ key: row.key, initial: row, confirmation }] : [];
    })
    .sort((left, right) => left.confirmation.deltaPercent - right.confirmation.deltaPercent);
}

/** The two snapshots, or `undefined` when either is missing or of another schema version: nothing is compared then. */
export async function loadComparison(
  basePath: string | undefined,
  headPath: string | undefined,
): Promise<Comparison | undefined> {
  const [base, head] = await Promise.all([
    loadExportsBenchmarkSnapshotOrUndefined(resolveCLIValue(basePath, 'base snapshot')),
    loadExportsBenchmarkSnapshotOrUndefined(resolveCLIValue(headPath, 'head snapshot')),
  ]);
  return base === undefined || head === undefined ? undefined : { base, head };
}

runCLIMain(import.meta.url, async () => {
  const [rawThreshold, basePath, headPath, repeatBase, repeatHead] = process.argv.slice(2);
  const threshold = parsePositiveCLINumber(rawThreshold, 'threshold');
  const initial = await loadComparison(basePath, headPath);
  const confirming = repeatBase !== undefined || repeatHead !== undefined;
  const repeat = confirming ? await loadComparison(repeatBase, repeatHead) : undefined;
  let rows: unknown[] = [];
  if (initial !== undefined && !confirming) rows = findBenchmarkRegressions(initial, threshold);
  else if (initial !== undefined && repeat !== undefined)
    rows = confirmBenchmarkRegressions(initial, repeat, threshold);
  process.stdout.write(JSON.stringify(rows) + '\n');
});
