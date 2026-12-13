import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vite-plus/test';
import { computeFingerprintOfDocument, createPlayFingerprintDocument, resolveChart } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { parseBMS, parseChartFile } from '@be-music/chart-parser';
import { preparePlaybackChart, resolvePlayChart } from '../index.ts';
import { runRecordedPlay } from '../test-support/recorded-play.ts';
import { verifyReplayChart } from './chart-verification.ts';
import { parseReplay, serializeReplay, type BeMusicReplay } from './format.ts';

const FIXTURES = join(import.meta.dirname, '../../../../test/fixtures');
const CHART_FILE = /\.(bms|bme|bml|pms|bmson)$/u;

/** Records a play of `source` without inputs, with the play document of what it played. */
async function record(
  source: BeMusicJSON,
  chartPath: string | undefined,
  extra: Parameters<typeof runRecordedPlay>[3] = {},
): Promise<{ replay: BeMusicReplay; playDocument: unknown }> {
  const { chart, randomDraws } = resolvePlayChart(source, { random: () => 0 });
  const { replay } = await runRecordedPlay(chart, [], 'lr2', {
    randomDraws,
    recordReplay: { sourceChart: source },
    ...(chartPath !== undefined ? { laneModeExtension: chartPath } : {}),
    ...extra,
  });
  return {
    replay: parseReplay(serializeReplay(replay)),
    playDocument: JSON.parse(JSON.stringify(createPlayFingerprintDocument(chart, { chartPath }))),
  };
}

function bms(lines: readonly string[]): BeMusicJSON {
  return parseBMS(['#PLAYER 1', '#BPM 150', ...lines].join('\n'));
}

/** Tempo changes, a STOP, an `#STP`, odd measure lengths, long notes, a mine, `#EXRANK` and `#TOTAL`. */
const GIMMICK_CHART = [
  '#RANK 1',
  '#TOTAL 260',
  '#LNOBJ ZZ',
  '#BPM01 133.333',
  '#STOP01 96',
  '#EXRANK01 80',
  '#STP 003.500 250',
  '#00102:0.75',
  '#00302:0.3333',
  '#00111:01000100',
  '#00112:0100ZZ00',
  '#00108:00010000',
  '#00209:00000100',
  '#00213:01010101',
  '#002D4:000A0000',
  '#002A0:00010000',
  '#00316:0101',
  '#00403:00C80000',
  '#00411:01010101',
  '#00514:01',
];

describe('verifyReplayChart', () => {
  // Two charts whose BPM never turns positive are left out: an unattended play of them does not end.
  const files = readdirSync(FIXTURES).filter(
    (name) => CHART_FILE.test(name) && name !== 'negative-bpm-undefined-slot.bms' && name !== 'nonpositive-bpm.bms',
  );

  test.each(files)('a recorded play of %s matches its play document', async (name) => {
    const source = await parseChartFile(join(FIXTURES, name));
    const { replay, playDocument } = await record(source, name);
    // The document is the one the play fingerprint was computed from.
    expect(computeFingerprintOfDocument(playDocument as never)).toBe(replay.chart.playFingerprint);
    const result = verifyReplayChart(replay, playDocument);
    // A negative BPM plays as LR2's reversal, which a document's timing does not reproduce.
    expect(result).toEqual(
      name === 'negative-bpm-reverse.bms' ? { status: 'unchecked', reason: 'timing' } : { status: 'verified' },
    );
  });

  test('a chart with tempo changes, stops, odd measures, long notes, mines and #EXRANK verifies', async () => {
    const { replay, playDocument } = await record(bms(GIMMICK_CHART), undefined);
    expect(replay.chart.notes.some((note) => note.type === 'long')).toBe(true);
    expect(replay.chart.notes.some((note) => note.type === 'mine')).toBe(true);
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
  });

  test.each(['ADD_LN', 'LEGACY', 'REMOVE'] as const)(
    'a play under long-note modifier %s that stays unassisted is checked on its note heads',
    async (longNoteModifier) => {
      // Without charge notes LEGACY converts nothing, and REMOVE of nothing is no assist.
      const source = bms(['#00111:01000100', '#00212:0101']);
      const preparedChart = preparePlaybackChart(
        resolveChart(source),
        { longNoteModifier, longNoteRate: 1 },
        0,
        () => 0,
      );
      const { replay, playDocument } = await record(source, undefined, {
        longNoteModifier,
        longNoteRate: 1,
        preparedChart,
      });
      expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
      replay.chart.notes[0]!.timeUs += 5_000;
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    },
  );

  test('a play under a mine modifier is checked on its notes, not its mines', async () => {
    const source = bms(['#00111:01000100', '#00212:0101']);
    const preparedChart = preparePlaybackChart(resolveChart(source), { mineModifier: 'ADD_RANDOM' }, 0, () => 0.99);
    const { replay, playDocument } = await record(source, undefined, { mineModifier: 'ADD_RANDOM', preparedChart });
    expect(replay.chart.notes.some((note) => note.type === 'mine')).toBe(true);
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
  });

  describe('an edited replay', () => {
    async function recorded(): Promise<{ replay: BeMusicReplay; playDocument: unknown }> {
      return await record(bms(GIMMICK_CHART), undefined);
    }
    const scorable = (replay: BeMusicReplay) => replay.chart.notes.filter((note) => note.type !== 'mine');

    test('a note moved in time is a mismatch', async () => {
      const { replay, playDocument } = await recorded();
      scorable(replay).at(-1)!.timeUs += 3_000;
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    });

    test('a dropped note is a mismatch', async () => {
      const { replay, playDocument } = await recorded();
      replay.chart.notes.splice(replay.chart.notes.indexOf(scorable(replay)[0]!), 1);
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    });

    test('an added note is a mismatch', async () => {
      const { replay, playDocument } = await recorded();
      replay.chart.notes.push({ id: 999, channel: '15', type: 'normal', timeUs: 1_000_000 });
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    });

    test('a note moved to another source lane is a mismatch, a rearranged one is not', async () => {
      const { replay, playDocument } = await recorded();
      const note = scorable(replay)[0]!;
      const lane = note.channel;
      note.sourceChannel = lane;
      note.channel = '17';
      expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
      delete note.sourceChannel;
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    });

    test('a long note cut to a tap, shortened or given another mode is a mismatch', async () => {
      for (const edit of [
        (note: BeMusicReplay['chart']['notes'][number]) => {
          note.type = 'normal';
          delete note.endTimeUs;
          delete note.lnMode;
        },
        (note: BeMusicReplay['chart']['notes'][number]) => {
          note.endTimeUs! -= 50_000;
        },
        (note: BeMusicReplay['chart']['notes'][number]) => {
          note.lnMode = 2;
        },
      ]) {
        const { replay, playDocument } = await recorded();
        edit(replay.chart.notes.find((note) => note.type === 'long')!);
        expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
      }
    });

    test('a judged note passed off as a FREE ZONE note is a mismatch', async () => {
      const { replay, playDocument } = await recorded();
      scorable(replay)[0]!.type = 'freezone';
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    });

    test('a removed mine is a mismatch', async () => {
      const { replay, playDocument } = await recorded();
      replay.chart.notes = replay.chart.notes.filter((note) => note.type !== 'mine');
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'mines' });
    });

    test('a wider judge rank is a mismatch, in its source value or its percent', async () => {
      const first = await recorded();
      first.replay.chart.judgeRank.sourceRank = 3;
      first.replay.chart.judgeRank.percent = 100;
      expect(verifyReplayChart(first.replay, first.playDocument)).toMatchObject({ reason: 'judge-rank' });
      const second = await recorded();
      second.replay.chart.judgeRank.percent = 100;
      expect(verifyReplayChart(second.replay, second.playDocument)).toMatchObject({ reason: 'judge-rank' });
      const third = await recorded();
      third.replay.chart.judgeRank.sourceExRank = 200;
      expect(verifyReplayChart(third.replay, third.playDocument)).toMatchObject({ reason: 'judge-rank' });
    });

    test('an edited #EXRANK change is a mismatch', async () => {
      const { replay, playDocument } = await recorded();
      expect(replay.chart.judgeRank.timeline).toHaveLength(1);
      replay.chart.judgeRank.timeline![0]!.exRankValue = 300;
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ reason: 'judge-rank' });
      delete replay.chart.judgeRank.timeline;
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ reason: 'judge-rank' });
    });

    test('another TOTAL is a mismatch', async () => {
      const { replay, playDocument } = await recorded();
      replay.chart.total = 900;
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'total' });
      delete replay.chart.total;
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'total' });
    });

    test('a made-up LR2 reversal is a mismatch', async () => {
      const { replay, playDocument } = await recorded();
      replay.chart.reversalTimeUs = 1_000_000;
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'reversal' });
    });

    test('another lane mode is a mismatch', async () => {
      const { replay, playDocument } = await recorded();
      replay.chart.laneMode = '9keys';
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'lane-mode' });
    });

    test('a malformed play document is a mismatch', async () => {
      const { replay } = await recorded();
      expect(verifyReplayChart(replay, { notes: 'none' })).toMatchObject({ status: 'mismatch', reason: 'document' });
      expect(verifyReplayChart(replay, null)).toMatchObject({ status: 'mismatch', reason: 'document' });
    });
  });

  test('an assisted play and a NONSTOP play are left unchecked', async () => {
    const { replay, playDocument } = await record(bms(['#00111:0101']), undefined);
    replay.chart.notes = [];
    expect(verifyReplayChart({ ...replay, play: { ...replay.play, autoScratch: true } }, playDocument)).toEqual({
      status: 'unchecked',
      reason: 'assisted',
    });
    expect(
      verifyReplayChart({ ...replay, play: { ...replay.play, course: { kind: 'nonstop' } } }, playDocument),
    ).toEqual({ status: 'unchecked', reason: 'nonstop' });
  });
});
