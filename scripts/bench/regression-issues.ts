import { readFile, writeFile } from 'node:fs/promises';
import { parsePositiveCLIInteger, parsePositiveCLINumber, resolveCLIValue, runCLIMain } from './cli-utils.ts';
import type { ComparedRow } from './compare-results.ts';

/** A case that lost the threshold in both measurement rounds (`confirmBenchmarkRegressions`). */
export interface ConfirmedRegression {
  key: string;
  initial: Pick<ComparedRow, 'deltaPercent'>;
  confirmation: Pick<ComparedRow, 'deltaPercent'>;
}

/** An issue the workflow filed before, open or closed. */
export interface TrackedIssue {
  number: number;
  state: string;
  body?: string | null;
}

/** The push whose regressions are filed. */
export interface RegressionRun {
  /** The `main` commit the push is compared with, and the pushed commit, both in full. */
  base: string;
  head: string;
  /** The least throughput loss that gets an issue, in percent. */
  threshold: number;
  /** Runs per commit in a measurement round. */
  repeats: number;
  runNumber: number;
  /** The repository, the benchmark report and the workflow run on GitHub. */
  repositoryURL: string;
  reportURL: string;
  runURL: string;
}

export interface RegressionIssuePlan {
  /** Issues to write, in order: a `number` to update, or a new issue without one. */
  writes: Array<{ number?: number; title: string; body: string }>;
  /** Cases left out, each with the closed issue that already covers its loss. */
  covered: Array<{ key: string; number: number }>;
}

const SUMMARY_START = '<!-- be-music-benchmark-summary:start -->';
const SUMMARY_END = '<!-- be-music-benchmark-summary:end -->';

/**
 * The issues to write for `rows`: the case's open issue gets the latest measurement, and a case without one gets a new
 * issue, unless its latest closed issue already covers the loss ({@link coversRegression}).
 */
export function planRegressionIssues(
  rows: readonly ConfirmedRegression[],
  issues: readonly TrackedIssue[],
  run: RegressionRun,
): RegressionIssuePlan {
  const plan: RegressionIssuePlan = { writes: [], covered: [] };
  for (const row of rows) {
    const marker = caseMarker(row.key);
    const ofCase = issues.filter((issue) => issue.body?.includes(marker));
    const open = ofCase.find((issue) => issue.state === 'open');
    const title = `Performance regression in ${row.key}`;
    if (open === undefined) {
      const closed = ofCase.reduce<TrackedIssue | undefined>(
        (latest, issue) => (latest === undefined || issue.number > latest.number ? issue : latest),
        undefined,
      );
      if (closed !== undefined && coversRegression(closed.body ?? '', row, run)) {
        plan.covered.push({ key: row.key, number: closed.number });
      } else {
        plan.writes.push({ title, body: `${marker}\n\n${formatSummary(row, run)}` });
      }
      continue;
    }
    const current = open.body ?? '';
    const summary = findSummary(current);
    const recordedRun = /<!-- be-music-benchmark-run:(\d+) -->/.exec(summary?.text ?? '')?.[1];
    // A later push already wrote its measurement.
    if (recordedRun !== undefined && Number(recordedRun) > run.runNumber) continue;
    const body =
      summary === undefined
        ? `${current}\n\n${formatSummary(row, run)}`
        : current.slice(0, summary.start) + formatSummary(row, run) + current.slice(summary.end);
    if (body !== current) plan.writes.push({ number: open.number, title, body });
  }
  return plan;
}

/**
 * Whether a closed issue covers the loss `row` measured: somebody judged a loss against the same `main` commit, and the
 * case has not become much slower since. `main` stands still between releases, so without this every closed issue came
 * back on the next push.
 *
 * "Much slower" is the loss that gets an issue in the first place, now measured from the throughput the closed issue
 * recorded, and it takes both rounds: the milder one of now is compared with the harsher one recorded. Of the 21 cases
 * filed again before this rule, 20 were at most 4% slower than their closed issue records, and one was 2.4 times slower.
 *
 * Why the issue was closed makes no difference, so a fix that is undone before the next release is not filed. The
 * benchmark report of the commit still lists it, and so does the job's log.
 */
function coversRegression(closedBody: string, row: ConfirmedRegression, run: RegressionRun): boolean {
  const recorded = readRecordedLoss(findSummary(closedBody)?.text ?? '');
  if (recorded === undefined || recorded.base !== run.base) return false;
  const left = 100 + Math.max(row.initial.deltaPercent, row.confirmation.deltaPercent);
  const leftThen = 100 - Math.max(...recorded.lossPercents);
  return left > leftThen * (1 - run.threshold / 100);
}

/** The base commit and the losses a summary written by {@link formatSummary} records. */
function readRecordedLoss(summary: string): { base: string; lossPercents: [number, number] } | undefined {
  const base = /compared with \[main `[0-9a-f]+`\]\([^)]*\/commit\/([0-9a-f]{40})\)/.exec(summary)?.[1];
  const losses = /^\| ([\d.]+)% \| ([\d.]+)% \|$/m.exec(summary);
  if (base === undefined || losses === null) return undefined;
  return { base, lossPercents: [Number(losses[1]), Number(losses[2])] };
}

function caseMarker(key: string): string {
  return `<!-- be-music-benchmark-case:${encodeURIComponent(key)} -->`;
}

/** The part of an issue the workflow owns; what somebody wrote around it is kept. */
function findSummary(body: string): { start: number; end: number; text: string } | undefined {
  const start = body.indexOf(SUMMARY_START);
  const end = start === -1 ? -1 : body.indexOf(SUMMARY_END, start);
  if (end === -1) return undefined;
  return { start, end: end + SUMMARY_END.length, text: body.slice(start, end) };
}

/** {@link readRecordedLoss} reads the commit and the losses back, from issues of earlier versions too. */
function formatSummary(row: ConfirmedRegression, run: RegressionRun): string {
  const commit = (branch: string, sha: string) =>
    `[${branch} \`${sha.slice(0, 8)}\`](${run.repositoryURL}/commit/${sha})`;
  const loss = ({ deltaPercent }: Pick<ComparedRow, 'deltaPercent'>) => `${(-deltaPercent).toFixed(1)}%`;
  return [
    SUMMARY_START,
    `<!-- be-music-benchmark-run:${run.runNumber} -->`,
    '## Latest confirmed regression',
    '',
    `\`${row.key}\` lost at least ${run.threshold}% throughput, and 1 µs or more per call, on ${commit('devel', run.head)} compared with ${commit('main', run.base)} in both measurement rounds. Each round alternated between the same commits on one runner, with ${run.repeats} runs per commit and no overlap between their ranges.`,
    '',
    '| Initial ops/s loss | Confirmed ops/s loss |',
    '| ---: | ---: |',
    `| ${loss(row.initial)} | ${loss(row.confirmation)} |`,
    '',
    `[Benchmark report](${run.reportURL}) · [Workflow run](${run.runURL})`,
    SUMMARY_END,
  ].join('\n');
}

// Reads the confirmed regressions and the filed issues from two JSON files and writes the plan to a third, for the push
// that GitHub Actions and the benchmark job describe in the environment.
runCLIMain(import.meta.url, async () => {
  const env = (name: string) => resolveCLIValue(process.env[name], name);
  const [rowsPath, issuesPath, planPath] = process.argv.slice(2);
  const rows = JSON.parse(await readFile(resolveCLIValue(rowsPath, 'regressions'), 'utf8')) as ConfirmedRegression[];
  const issues = JSON.parse(await readFile(resolveCLIValue(issuesPath, 'issues'), 'utf8')) as TrackedIssue[];
  const repositoryURL = `${env('GITHUB_SERVER_URL')}/${env('GITHUB_REPOSITORY')}`;
  const plan = planRegressionIssues(rows, issues, {
    base: env('BENCH_BASE_SHA'),
    head: env('GITHUB_SHA'),
    threshold: parsePositiveCLINumber(env('BENCH_ISSUE_THRESHOLD'), 'BENCH_ISSUE_THRESHOLD'),
    repeats: parsePositiveCLIInteger(env('BENCH_REPEATS'), 'BENCH_REPEATS'),
    runNumber: parsePositiveCLIInteger(env('GITHUB_RUN_NUMBER'), 'GITHUB_RUN_NUMBER'),
    repositoryURL,
    reportURL: env('BENCH_REPORT_URL'),
    runURL: `${repositoryURL}/actions/runs/${env('GITHUB_RUN_ID')}`,
  });
  for (const { key, number } of plan.covered) {
    process.stdout.write(`${key}: closed issue ${number} covers this loss.\n`);
  }
  await writeFile(resolveCLIValue(planPath, 'plan'), JSON.stringify(plan));
});
