import { createPlayFingerprintDocument } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser/core';
import { describe, expect, test } from 'vite-plus/test';
import { playConditional } from '../core/characterization/conditional.ts';
import { tap } from '../core/characterization/harness.ts';
import { resolvePlayChart } from '../core/play-chart.ts';
import { findNoteTheBlocksDoNotGive } from './chart-verification-blocks.ts';
import { verifyReplayChart, type BeMusicReplay, type ReplayArrangedNotes } from './index.ts';

/**
 * The block at 1 s starts a long note at 2.5 s, which ends at 4 s, over the note at 3 s. The one at 3 s takes its end
 * away, and the note is back.
 */
const lines = [
  '#LNTYPE 1',
  '#00315:01',
  '#CONDITIONAL 1',
  '#WHEN COMBO>=0',
  '#00255:0001',
  '#DEFAULT',
  '#ENDCONDITIONAL',
  '#CONDITIONAL 3',
  '#WHEN COMBO>=0',
  '#DEFAULT',
  '#00455:01',
  '#ENDCONDITIONAL',
  '#00511:01',
];

async function playBlocks(): Promise<BeMusicReplay> {
  const { replay } = await playConditional({ lines, script: tap(5000, '11'), judgeRuleset: 'lr2' });
  return replay;
}

function forge(replay: BeMusicReplay, change: (arranged: ReplayArrangedNotes) => void): BeMusicReplay {
  const forged = structuredClone(replay);
  change(forged.chart.arrangedNotes!);
  return forged;
}

describe('the notes the blocks of a replay lead to', () => {
  test('are the notes it was played with', async () => {
    const replay = await playBlocks();
    expect(replay.chart.arrangedNotes?.changesRecorded).toBe(true);
    expect(findNoteTheBlocksDoNotGive(replay)).toBeUndefined();
  });

  test.each<[string, (arranged: ReplayArrangedNotes, replay: BeMusicReplay) => void]>([
    ['leaves out a note the blocks bring back', ({ added }) => void added.splice(0, 1)],
    [
      'leaves out a note outside the blocks',
      ({ removed }, { chart }) => void removed.push(chart.notes.findIndex(({ channel }) => channel === '11')),
    ],
    ['leaves out what a block did', ({ added }) => delete added[0]!.changes],
    ['takes a note away', ({ added }) => (added[0]!.changes = [{ block: 1, inPlay: false }])],
    ['moves a note', ({ added }) => (added[0]!.changes = [{ block: 1, inPlay: true, timeUs: 3_500_000 }])],
    ['has a note more', ({ added }) => void added.push({ channel: '13', type: 'normal', timeUs: 500_000 })],
  ])('refuse a replay whose layout %s', async (_name, change) => {
    const replay = await playBlocks();
    const forged = forge(replay, (arranged) => change(arranged, replay));
    const detail = expect.stringMatching(/^the blocks (do not )?leave /);
    expect(findNoteTheBlocksDoNotGive(forged)).toEqual(detail);

    const { chart } = resolvePlayChart(parseBMS(['#BPM 240', ...lines].join('\n')), { conditionalBranches: true });
    const document = JSON.parse(JSON.stringify(createPlayFingerprintDocument(chart, { chartPath: undefined })));
    expect(verifyReplayChart(forged, document)).toEqual({ status: 'mismatch', reason: 'notes', detail });
  });

  test('say nothing of a replay that does not hold what the blocks did', async () => {
    const older = forge(await playBlocks(), (arranged) => delete arranged.changesRecorded);
    expect(findNoteTheBlocksDoNotGive(older)).toBeUndefined();
  });
});
