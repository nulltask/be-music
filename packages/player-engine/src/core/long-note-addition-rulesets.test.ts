import { expect, test } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser';
import { observePlay } from './characterization/harness.ts';

// One note on key 1 at 0 s, and a BGM row at 1 s for the added long note to end on.
const chart = (): ReturnType<typeof parseBMS> => parseBMS('#BPM 120\n#TOTAL 200\n#WAV01 a.wav\n#00011:01\n#00001:0001');

// Long-note addition is offered under every judge ruleset (#774). The added long notes keep the kind
// the option names under each of them (ADR 0063): an LN is judged once, a CN and an HCN at the head and the tail.
test.each(
  (['lr2', 'beatoraja', '____', 'plugout'] as const).flatMap((ruleset) => [
    [ruleset, 'ADD_LN', 1] as const,
    [ruleset, 'ADD_CN', 2] as const,
    [ruleset, 'ADD_HCN', 2] as const,
  ]),
)('%s judges %s as the kind it names', async (ruleset, longNoteModifier, judgments) => {
  const play = await observePlay({
    driver: 'auto',
    chart: chart(),
    options: { judgeRuleset: ruleset, longNoteModifier },
  });
  expect(play.outcome).toBe('completed');
  expect(play.summary?.total).toBe(judgments);
  expect(play.replay?.play).toMatchObject({ longNoteModifier, longNoteModifierChangeCount: 1 });
  expect(play.simulated?.[ruleset]?.noteCount).toBe(judgments);
});
