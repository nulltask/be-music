import { describe, expect, it } from 'vite-plus/test';
import {
  planRegressionIssues,
  type ConfirmedRegression,
  type RegressionRun,
  type TrackedIssue,
} from './regression-issues.ts';

const BASE = 'b'.repeat(40);
const RUN: RegressionRun = {
  base: BASE,
  head: 'a'.repeat(40),
  threshold: 20,
  repeats: 5,
  runNumber: 100,
  repositoryURL: 'https://github.com/owner/repo',
  reportURL: 'https://github.com/owner/repo/commit/a#commitcomment-1',
  runURL: 'https://github.com/owner/repo/actions/runs/1',
};

function lost(initial: number, confirmed = initial, key = 'pkg.slow'): ConfirmedRegression {
  return { key, initial: { deltaPercent: -initial }, confirmation: { deltaPercent: -confirmed } };
}

/** The issue the workflow files for `row`, as GitHub lists it later. */
function filed(number: number, row: ConfirmedRegression, state = 'closed', run: Partial<RegressionRun> = {}) {
  const [write] = planRegressionIssues([row], [], { ...RUN, runNumber: 1, ...run }).writes;
  return { number, state, body: write!.body } satisfies TrackedIssue;
}

describe('planRegressionIssues', () => {
  it('files a case without an issue', () => {
    const { writes, covered } = planRegressionIssues([lost(26.74, 29.81)], [], RUN);
    expect(covered).toEqual([]);
    expect(writes).toHaveLength(1);
    expect(writes[0]).not.toHaveProperty('number');
    expect(writes[0]!.title).toBe('Performance regression in pkg.slow');
    expect(writes[0]!.body).toContain('<!-- be-music-benchmark-case:pkg.slow -->');
    expect(writes[0]!.body).toContain('| 26.7% | 29.8% |');
    expect(writes[0]!.body).toContain(
      `compared with [main \`bbbbbbbb\`](https://github.com/owner/repo/commit/${BASE})`,
    );
  });

  it('writes the latest measurement into the open issue and keeps what surrounds it', () => {
    const open = filed(7, lost(30), 'open');
    open.body = `${open.body}\n\nLooked into it: the cost of a new rule.`;
    const { writes } = planRegressionIssues([lost(40)], [open, filed(9, lost(40))], RUN);
    expect(writes.map(({ number }) => number)).toEqual([7]);
    expect(writes[0]!.body).toContain('| 40.0% | 40.0% |');
    expect(writes[0]!.body).not.toContain('30.0%');
    expect(writes[0]!.body).toContain('Looked into it: the cost of a new rule.');
  });

  it('leaves an open issue alone when a later run wrote it, or when nothing changed', () => {
    expect(planRegressionIssues([lost(40)], [filed(7, lost(30), 'open', { runNumber: 101 })], RUN).writes).toEqual([]);
    expect(planRegressionIssues([lost(30)], [filed(7, lost(30), 'open', { runNumber: 100 })], RUN).writes).toEqual([]);
  });

  it('does not file again a loss that a closed issue already covers', () => {
    // 21.7% / 20.1% were closed and measured again at 24.3% / 22.3%.
    const plan = planRegressionIssues([lost(24.3, 22.3)], [filed(1980, lost(21.7, 20.1))], RUN);
    expect(plan).toEqual({ writes: [], covered: [{ key: 'pkg.slow', number: 1980 }] });
  });

  it('files again a case that became much slower in both rounds than its closed issue records', () => {
    const closed = [filed(1876, lost(52.7, 52.8))];
    expect(planRegressionIssues([lost(80.6, 82.5)], closed, RUN).writes).toHaveLength(1);
    expect(planRegressionIssues([lost(82.5, 55)], closed, RUN).writes).toEqual([]);
    // From half the throughput, a loss of 20% leaves 40%.
    expect(planRegressionIssues([lost(60)], [filed(1, lost(50))], RUN).writes).toHaveLength(1);
    expect(planRegressionIssues([lost(59.9)], [filed(1, lost(50))], RUN).writes).toEqual([]);
  });

  it('files the case again once main moves', () => {
    const closed = filed(1, lost(30), 'closed', { base: 'c'.repeat(40) });
    expect(planRegressionIssues([lost(30)], [closed], RUN).writes).toHaveLength(1);
  });

  it('compares with the latest of several closed issues', () => {
    const issues = [filed(3, lost(25)), filed(1, lost(90))];
    expect(planRegressionIssues([lost(80)], issues, RUN).writes).toHaveLength(1);
    expect(planRegressionIssues([lost(25)], issues, RUN).covered).toEqual([{ key: 'pkg.slow', number: 3 }]);
  });

  it('matches the case by its whole key', () => {
    const closed = filed(1, lost(30, 30, 'pkg.slowest'));
    expect(planRegressionIssues([lost(30)], [closed], RUN).writes).toHaveLength(1);
  });

  it('files the case when the closed issue holds no measurement it can read', () => {
    const marker = '<!-- be-music-benchmark-case:pkg.slow -->';
    const issues = [
      { number: 1, state: 'closed', body: marker },
      { number: 2, state: 'closed', body: null },
    ];
    expect(planRegressionIssues([lost(30)], issues, RUN).writes).toHaveLength(1);
  });

  it('reads an issue written before the least loss per call was part of the text', () => {
    const closed = filed(1, lost(30));
    closed.body = closed.body.replace(', and 1 µs or more per call,', '');
    expect(planRegressionIssues([lost(30)], [closed], RUN).covered).toEqual([{ key: 'pkg.slow', number: 1 }]);
  });
});
