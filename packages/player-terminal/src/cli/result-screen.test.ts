import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import type { PlayerSummary } from '@be-music/player-engine';
import type { RulesetId } from '@be-music/player-engine/ruleset';
import { showResultScreen } from './result-screen.ts';

const { stdin, stdout } = process;
const original = { stdin: stdin.isTTY, stdout: stdout.isTTY, setRawMode: stdin.setRawMode };

beforeEach(() => {
  stdin.isTTY = true;
  stdout.isTTY = true;
  stdin.setRawMode = () => stdin;
});

afterEach(() => {
  stdin.isTTY = original.stdin;
  stdout.isTTY = original.stdout;
  stdin.setRawMode = original.setRawMode;
  stdin.pause();
  vi.restoreAllMocks();
});

async function resultLines(
  judgeRuleset: RulesetId,
  score: number,
  counts: Partial<PlayerSummary> = {},
): Promise<string[]> {
  const output: string[] = [];
  vi.spyOn(stdout, 'write').mockImplementation((chunk) => {
    output.push(String(chunk));
    return true;
  });
  const summary = {
    total: 4,
    perfect: 4,
    great: 0,
    good: 0,
    bad: 0,
    poor: 0,
    emptyPoor: 0,
    fast: 0,
    slow: 0,
    exScore: 8,
    score,
    ...counts,
  };
  const closed = showResultScreen('/bms', { chartPath: '/bms/a.bms', summary, judgeRuleset });
  stdin.emit('keypress', '\r', { name: 'return', sequence: '\r', ctrl: false, meta: false, shift: false });
  await closed;
  return output.join('').split('\n');
}

test('shows the score out of the maximum of the ruleset the play was judged under', async () => {
  expect(await resultLines('lr2', 200000)).toContain('EX-SCORE 8/8  SCORE 200000/200000');
  expect(await resultLines('plugout', 100000)).toContain('EX-SCORE 8/8  SCORE 100000/100000');
});

test('counts no mine hit among the judged notes of a play that failed', async () => {
  // Two notes judged, and three mine hits, which LR2 counts as POORs.
  const lines = await resultLines('lr2', 50000, { perfect: 1, poor: 4, minePoor: 3 });
  expect(lines).toContain('NOTES 2/4');
  expect(lines).toContain('PGREAT 1  GREAT 0  GOOD 0  BAD 0  POOR 4');
});

test("counts the empty POORs into LR2's POOR alone", async () => {
  const counts = { perfect: 2, poor: 2, emptyPoor: 5 };
  expect(await resultLines('lr2', 50000, counts)).toContain('PGREAT 2  GREAT 0  GOOD 0  BAD 0  POOR 7');
  expect(await resultLines('beatoraja', 4, counts)).toContain('PGREAT 2  GREAT 0  GOOD 0  BAD 0  POOR 2');
});

test('leaves SCORE out under a ruleset that has none', async () => {
  expect(await resultLines('beatoraja', 8)).toContain('EX-SCORE 8/8');
  expect(await resultLines('dx', 8)).toContain('EX-SCORE 8/8');
});
