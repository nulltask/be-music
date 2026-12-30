import { describe, expect, test } from 'vite-plus/test';
import { createPlayFingerprintDocument } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser/core';
import { classifyReplayAssists, resolveReplayRecordPolicy } from '../../records/assist-policy.ts';
import { verifyReplayChart } from '../../replay/chart-verification.ts';
import { parseReplay, serializeReplay } from '../../replay/index.ts';
import type { PlayerOptions } from '../engine-types.ts';
import { resolvePlayChart } from '../play-chart.ts';
import { observePlay } from './harness.ts';

/**
 * Plays a chart whose block picks `#WHEN` or `#DEFAULT`, missing every note: `other` and `byDefault` are the lines of the
 * two branches, which a player who misses the 4 notes of measure 1 leaves for good.
 */
async function play(
  { takes, other = [], byDefault = [] }: { takes: 'other' | 'default'; other?: string[]; byDefault?: string[] },
  options: Partial<PlayerOptions>,
) {
  const source = parseBMS(
    [
      '#BPM 240',
      '#TOTAL 200',
      '#LNTYPE 1',
      '#LNMODE 2',
      '#WAV01 a.wav',
      '#WAV02 b.wav',
      // Lane 11 has a note at every time of these, so ADD CN makes a long note of none.
      '#00111:01010101',
      '#00211:01',
      '#00311:01',
      '#00411:01',
      '#CONDITIONAL 2',
      takes === 'other' ? '#WHEN MISS>=1' : '#WHEN MISS>=99',
      ...other,
      '#DEFAULT',
      ...byDefault,
      '#ENDCONDITIONAL',
    ].join('\n'),
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const { replay: recorded } = await observePlay({
    driver: 'manual',
    chart,
    options: { conditionalChart, judgeRuleset: 'beatoraja', ...options },
  });
  const replay = parseReplay(serializeReplay(recorded!));
  expect(replay.chart.conditionalBlocks?.[0]?.branch).toBe(takes === 'other' ? 0 : 1);
  const document = JSON.parse(JSON.stringify(createPlayFingerprintDocument(chart, { chartPath: undefined })));
  return { replay, document };
}

/** Each option an assist depends on, with the lines it changes. */
const OPTIONS: [string, Partial<PlayerOptions>, string[], string, 'light' | 'assist' | 'no-save'][] = [
  ['mine REMOVE', { mineModifier: 'REMOVE' }, ['#002D2:0101'], 'mine-remove', 'light'],
  ['EXTRA NOTE', { extraNoteDepth: 1 }, ['#00201:0202'], 'extra-notes', 'assist'],
  ['long-note REMOVE', { longNoteModifier: 'REMOVE' }, ['#00252:0101'], 'long-note:REMOVE', 'assist'],
  ['LEGACY NOTE', { longNoteModifier: 'LEGACY' }, ['#00252:0101'], 'long-note:LEGACY', 'light'],
  ['ADD CN', { longNoteModifier: 'ADD_CN', longNoteRate: 1 }, ['#00212:01'], 'long-note:ADD_CN', 'assist'],
  ['FORCE LN', { longNoteOverride: 'FORCE_LN' }, ['#00252:0101'], 'long-note-override:FORCE_LN', 'no-save'],
];

describe.each(OPTIONS)('%s and the branches of a #CONDITIONAL block', (_name, options, lines, option, assistClass) => {
  test('is no assist for what it did to the branch the play did not take', async () => {
    const untaken = [
      await play({ takes: 'default', other: lines }, options),
      await play({ takes: 'other', byDefault: lines }, options),
    ];
    for (const { replay, document } of untaken) {
      expect(classifyReplayAssists(replay)).toEqual([]);
      expect(resolveReplayRecordPolicy(replay)).toMatchObject({ keepsRecord: true, updatesScore: true });
      expect(resolveReplayRecordPolicy(replay).scoreboard).toBe('main');
      expect(verifyReplayChart(replay, document)).toEqual(
        replay.chart.conditionalBlocks![0]!.branch === 1
          ? { status: 'verified' }
          : { status: 'unchecked', reason: 'conditional' },
      );
    }
  });

  test('is one for what it did to the branch the play took', async () => {
    const taken = [
      await play({ takes: 'other', other: lines }, options),
      await play({ takes: 'default', byDefault: lines }, options),
    ];
    for (const { replay, document } of taken) {
      expect(classifyReplayAssists(replay)).toEqual([expect.objectContaining({ option, assistClass })]);
      expect(verifyReplayChart(replay, document).status).not.toBe('mismatch');
    }
  });
});

describe('the mines a play had', () => {
  const removed = async (lines: string[]) => {
    const source = parseBMS(['#BPM 240', '#WAV01 a.wav', '#00111:01010101', ...lines].join('\n'));
    const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
    const options = { conditionalChart, judgeRuleset: 'beatoraja', mineModifier: 'REMOVE' } as const;
    const { replay } = await observePlay({ driver: 'manual', chart, options });
    const document = JSON.parse(JSON.stringify(createPlayFingerprintDocument(chart, { chartPath: undefined })));
    expect(verifyReplayChart(replay!, document).status).not.toBe('mismatch');
    const { mines } = replay!.play;
    return mines?.modifier === 'REMOVE' ? mines.removed : undefined;
  };

  test('are each counted once when a branch changes the tempo', async () => {
    const tempo = [
      '#CONDITIONAL 2',
      '#WHEN MISS>=1',
      '#00303:78',
      '#003D2:01',
      '#DEFAULT',
      '#003D2:0101',
      '#ENDCONDITIONAL',
    ];
    expect(await removed([...tempo, '#004D3:01', '#00511:01'])).toBe(2);
  });

  test('are none of a nested block whose parent took another branch', async () => {
    const nested = (condition: string) => [
      '#CONDITIONAL 2',
      `#WHEN ${condition}`,
      '#CONDITIONAL 3',
      '#WHEN MISS>=99',
      '#003D2:01',
      '#DEFAULT',
      '#003D2:0101',
      '#ENDCONDITIONAL',
      '#DEFAULT',
      '#003D3:01010101',
      '#ENDCONDITIONAL',
      '#00511:01',
    ];
    expect(await removed(nested('MISS>=1'))).toBe(2);
    expect(await removed(nested('MISS>=99'))).toBe(4);
  });
});
