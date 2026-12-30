import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vite-plus/test';
import { computeFingerprintOfDocument, createPlayFingerprintDocument, resolveChart } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { parseBMS, parseBmson, parseChartFile, parseLRX } from '@be-music/chart-parser';
import { applyUndefinedLongNoteMode, prepareNonstopCourse, type CourseConstraint } from '../course/index.ts';
import { preparePlaybackChart, resolvePlayChart } from '../index.ts';
import { arrangeChartLanes } from '../lane-arrangement.ts';
import { runRecordedPlay } from '../test-support/recorded-play.ts';
import { verifyReplayChart, type ReplayChartMismatchReason } from './chart-verification.ts';
import { parseReplay, serializeReplay, type BeMusicReplay, type ReplayChart, type ReplayNote } from './format.ts';
import { simulateReplay } from './simulate.ts';

const FIXTURES = join(import.meta.dirname, '../../../../test/fixtures');
const CHART_FILE = /\.(bms|bme|bml|pms|bmson)$/u;

/** Records a play of `source` without inputs, with the play document of what it played. */
async function record(
  source: BeMusicJSON,
  chartPath: string | undefined,
  extra: Parameters<typeof runRecordedPlay>[3] = {},
  ruleset: Parameters<typeof runRecordedPlay>[2] = 'lr2',
  /** What the host plays instead of the resolved chart (beatoraja's LN MODE); the fingerprints stay the source's. */
  played: (chart: BeMusicJSON) => BeMusicJSON = (chart) => chart,
): Promise<{ replay: BeMusicReplay; playDocument: unknown }> {
  const { chart, randomDraws } = resolvePlayChart(source, { random: () => 0 });
  const { replay } = await runRecordedPlay(played(chart), [], ruleset, {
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

/** Records a play whose lanes a host arranged, as the browser player does. */
async function recordArranged(
  lines: readonly string[],
  arrangement: Omit<Parameters<typeof arrangeChartLanes>[1], 'random'>,
  randomSeed1P = '1234',
): Promise<Awaited<ReturnType<typeof record>>> {
  const source = bms(lines);
  const preparedChart = preparePlaybackChart(resolveChart(source), {}, 0, () => 0);
  arrangeChartLanes(preparedChart, { ...arrangement, randomSeed1P, randomSeed2P: '5678', random: () => 0 });
  return record(source, undefined, { preparedChart });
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

  const rulesets = ['lr2', 'beatoraja', 'dx'] as const;
  const corpus = files.flatMap((name) => rulesets.map((ruleset) => [name, ruleset] as const));

  test.each(corpus)('a recorded play of %s under %s matches its play document', async (name, ruleset) => {
    const source = await parseChartFile(join(FIXTURES, name));
    const { replay, playDocument } = await record(source, name, {}, ruleset);
    // The document is the one the play fingerprint was computed from.
    expect(computeFingerprintOfDocument(playDocument as never)).toBe(replay.chart.playFingerprint);
    const result = verifyReplayChart(replay, playDocument);
    // A negative BPM plays as LR2's reversal, which a document's timing does not reproduce.
    expect(result).toEqual(
      name === 'negative-bpm-reverse.bms' ? { status: 'unchecked', reason: 'timing' } : { status: 'verified' },
    );
  });

  test.each(['OFF', 'REMOVE'] as const)(
    'a chart with KaleidBeat potions, dummy notes, bar lines, FREE ZONE objects and an HLN verifies (mines %s)',
    async (mineModifier) => {
      const source = bms([
        '#HLNOBJ ZZ',
        '#00111:01010101',
        '#001F2:000A0000',
        '#001D3:00000500',
        '#001H4:01000000',
        '#001L5:00010000',
        '#001N5:00000100',
        '#001J4:00010100',
        '#001ST:00010000',
        '#001SF:01000000',
        '#00212:0100ZZ00',
      ]);
      const { replay, playDocument } = await record(source, undefined, { mineModifier }, 'beatoraja');
      expect(replay.chart.notes.filter((note) => note.type === 'potion')).toHaveLength(1);
      expect(replay.chart.notes.filter((note) => note.type === 'mine')).toHaveLength(mineModifier === 'OFF' ? 1 : 0);
      expect(replay.chart.notes.find((note) => note.type === 'long')?.lnMode).toBe(4);
      expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    },
  );

  test('a chart that starts at a negative BPM is unchecked, not refused', async () => {
    const source = bms(['#BPM -150', '#00103:78', '#00111:0101', '#00211:01']);
    const { replay, playDocument } = await record(source, undefined);
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'unchecked', reason: 'timing' });
  });

  test('a chart without a single object verifies, and a play of another chart does not pass for it', async () => {
    const { replay, playDocument } = await record(bms(['#00104:01']), undefined);
    expect(replay.chart).toMatchObject({ laneMode: 'UNKNOWN', notes: [] });
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    const other = await record(bms(['#00111:01']), undefined);
    expect(verifyReplayChart(replay, other.playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    other.replay.chart.laneMode = 'UNKNOWN';
    expect(verifyReplayChart(other.replay, other.playDocument)).toMatchObject({ reason: 'lane-mode' });
  });

  test('a chart whose lane mode a dummy object decides verifies', async () => {
    const { replay, playDocument } = await record(bms(['#00111:0101', '#001H8:01']), undefined);
    expect(replay.chart.laneMode).toBe('7 KEY SP');
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
  });

  test('a play that starts before its chart verifies, and keeps the fingerprints of one that does not', async () => {
    const source = bms(GIMMICK_CHART);
    const plain = await record(source, undefined);
    const { replay, playDocument } = await record(source, undefined, { openingMeasureSeconds: 1.6 });
    expect(replay.play.openingMeasureUs).toBe(1_600_000);
    expect(replay.chart).toEqual(plain.replay.chart);
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    // The chart still has to be the one the document describes.
    const moved = structuredClone(replay);
    moved.chart.notes[1]!.timeUs += 5000;
    expect(verifyReplayChart(moved, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
  });

  describe('judged FREE ZONEs', () => {
    const ZONE_CHART = [
      '#00111:01010101',
      '#001SF:01010000',
      '#00116:00010000',
      '#002SG:01000100',
      '#003SG:00010000',
      '#003SH:01000000',
      '#00321:01000000',
    ];
    const zonesOf = (replay: BeMusicReplay) => replay.chart.notes.filter((note) => note.zone === true);

    test('a chart with merged, paired and unpaired zone objects verifies', async () => {
      const { replay, playDocument } = await record(bms(ZONE_CHART), undefined);
      // On 17 the merged SF zone, the SG pair and the one-beat zone of the third SG object; the SH zone on 27.
      expect(zonesOf(replay).map((note) => note.channel)).toEqual(['17', '17', '27', '17']);
      expect(replay.chart.notes.filter((note) => note.zoneInner === true)).toHaveLength(1);
      expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    });

    test('a moved, added or removed zone is a mismatch', async () => {
      for (const edit of [
        (replay: BeMusicReplay) => {
          zonesOf(replay)[0]!.timeUs += 50_000;
        },
        (replay: BeMusicReplay) => {
          replay.chart.notes.push({ ...zonesOf(replay)[0]! });
        },
        (replay: BeMusicReplay) => {
          const removed = zonesOf(replay)[0]!;
          replay.chart.notes = replay.chart.notes.filter((note) => note !== removed);
        },
        (replay: BeMusicReplay) => {
          // The zone no longer reaches its second object.
          zonesOf(replay)[0]!.endTimeUs! -= 500_000;
        },
      ]) {
        const { replay, playDocument } = await record(bms(ZONE_CHART), undefined);
        edit(replay);
        expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
      }
    });

    test('a play that records none of its zones is a mismatch', async () => {
      const { replay, playDocument } = await record(bms(ZONE_CHART), undefined);
      const inner = replay.chart.notes.filter((note) => note.zoneInner === true);
      replay.chart.notes = replay.chart.notes.filter((note) => note.zone !== true);
      for (const note of inner) delete note.zoneInner;
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    });

    test.each([
      // Lane 7 is a key of a nine-key chart, and channel 17 the pedal of a foot-pedal chart.
      ['a nine-key chart', ['#00111:0101', '#00122:01', '#002SF:0100'], 'nine.pms', '9 KEY (PMS-STD)', 0],
      ['a pedal on channel 17', ['#00111:0101', '#00117:01', '#002SF:0100'], 'pedal(FP).bms', 'FOOTPEDAL', 0],
      ['a pedal on channel 26', ['#00111:0101', '#00126:01', '#002SF:0100'], 'pedal.bms', 'FOOTPEDAL', 1],
      ['a five-key chart', ['#00111:0101', '#002SG:0100'], undefined, '5 KEY SP', 1],
    ] as const)('zone objects build zones on a FREE ZONE only: %s', async (_name, lines, path, laneMode, zones) => {
      const { replay, playDocument } = await record(bms(lines), path);
      expect(replay.chart.laneMode).toBe(laneMode);
      expect(zonesOf(replay)).toHaveLength(zones);
      expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    });

    test('a zone that ends later than its objects place it is a mismatch', async () => {
      const { replay, playDocument } = await record(bms(ZONE_CHART), undefined);
      for (const index of zonesOf(replay).keys()) {
        const edited = structuredClone(replay);
        zonesOf(edited)[index]!.endTimeUs! += 200_000;
        expect(verifyReplayChart(edited, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
      }
    });

    test('a tap inside a zone is marked as its inner note, and no other note there is', async () => {
      const { replay, playDocument } = await record(bms(ZONE_CHART), undefined);
      const unmarked = structuredClone(replay);
      delete unmarked.chart.notes.find((note) => note.zoneInner === true)!.zoneInner;
      expect(verifyReplayChart(unmarked, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
      // Outside every zone the mark would take the note out of the note count, which raises the DJ LEVEL and the lamp.
      const marked = structuredClone(replay);
      marked.chart.notes.find((note) => note.channel === '11')!.zoneInner = true;
      const noteCount = (played: BeMusicReplay): number => simulateReplay(played, { ruleset: 'lr2' }).noteCount;
      expect(noteCount(marked)).toBe(noteCount(replay) - 1);
      expect(verifyReplayChart(marked, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    });

    test.each([
      // The #LNOBJ object right after a zone's first object ends the zone, however far away it is.
      ['ended by #LNOBJ', ['#LNOBJ ZZ', '#00111:01', '#002SF:0100', '#003SF:00ZZ', '#00216:0101'], 1],
      // Two zones meet where a channel has two objects at one position, which the document lists once.
      ['with a doubled object', ['#00111:01', '#002SG:0101', '#002SG:0001', '#003SG:0100'], 2],
      // Objects one beat apart make one zone, across a measure whose length the document rounds.
      ['across an odd measure', ['#00111:01', '#00202:0.3333', '#002SF:01', '#003SF:01010000'], 2],
      // A FREE ZONE note that starts with a zone is played as one of them.
      ['starting with a FREE ZONE note', ['#00111:01', '#00217:02', '#002SF:01'], 1],
      ['of both channels at one position', ['#00111:01', '#002SF:01', '#002SG:01'], 1],
    ] as const)('zones %s verify, and not with another end', async (_name, lines, count) => {
      const { replay, playDocument } = await record(bms(lines), undefined);
      expect(zonesOf(replay)).toHaveLength(count);
      expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
      zonesOf(replay)[0]!.endTimeUs! += 200_000;
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    });

    test('a zone that a FREE ZONE note starts with may be missing', async () => {
      const { replay, playDocument } = await record(bms(['#00111:01', '#00217:01', '#002SF:02']), undefined);
      expect(zonesOf(replay)).toHaveLength(0);
      expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    });

    test.each([
      { longNoteModifier: 'REMOVE' },
      { longNoteModifier: 'ADD_LN', longNoteRate: 1 },
      { longNoteOverride: 'FORCE_CN' },
    ] as const)('zones and FREE ZONE notes are no long notes under %o', async (options) => {
      const source = bms([...ZONE_CHART, '#00417:01000000']);
      const preparedChart = preparePlaybackChart(resolveChart(source), options, 0, () => 0);
      const { replay, playDocument } = await record(source, undefined, { ...options, preparedChart });
      expect(zonesOf(replay)).toHaveLength(4);
      expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    });

    test.each([
      { selection: { random1P: 'MIRROR' } },
      { selection: { random1P: 'S-RANDOM-EX', random2P: 'S-RANDOM-EX' } },
      { selection: { random1P: 'ALL-SCRATCH' } },
      { selection: {}, dpFlip: true },
      { selection: { random1P: 'RANDOM-EX', random2P: 'OFF' }, dpFlip: true },
    ] as const)('zones and their inner notes verify where %o plays them', async (arrangement) => {
      const { replay, playDocument } = await recordArranged(
        ['#PLAYER 3', ...ZONE_CHART, '#00126:01000000'],
        arrangement,
      );
      expect(zonesOf(replay)).toHaveLength(4);
      expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
      zonesOf(replay)[0]!.endTimeUs! += 200_000;
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    });

    test('a zone on a chart without zone objects is a mismatch', async () => {
      const { replay, playDocument } = await record(bms(['#00111:01010101', '#00117:01000000']), undefined);
      const column = replay.chart.notes.find((note) => note.type === 'freezone')!;
      column.zone = true;
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    });
  });

  test.each([{ selection: { random1P: 'MIRROR' } }, { selection: {}, dpFlip: true }] as const)(
    'FREE ZONE notes, potions and mines keep their charted lane when %o moves them',
    async (arrangement) => {
      const { replay, playDocument } = await recordArranged(
        ['#PLAYER 3', '#00111:0101', '#00121:01', '#00117:01', '#001F1:000A', '#001D2:000A'],
        arrangement,
      );
      expect(replay.chart.notes.map((note) => note.type).sort()).toEqual([
        'freezone',
        'mine',
        'normal',
        'normal',
        'normal',
        'potion',
      ]);
      expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    },
  );

  test('a chart with tempo changes, stops, odd measures, long notes, mines and #EXRANK verifies', async () => {
    const { replay, playDocument } = await record(bms(GIMMICK_CHART), undefined);
    expect(replay.chart.notes.some((note) => note.type === 'long')).toBe(true);
    expect(replay.chart.notes.some((note) => note.type === 'mine')).toBe(true);
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
  });

  test('a bmson replay with a #RANK is a mismatch: the rulesets would judge by it', async () => {
    const source = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240 },
        sound_channels: [{ name: 'a.wav', notes: [{ x: 1, y: 960, l: 0, c: false }] }],
      }),
    );
    const { replay, playDocument } = await record(source, 'chart.bmson');
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    replay.chart.judgeRank.rank = { value: 3, unit: 'index' };
    expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'judge-rank' });
  });

  test('#EXRANK values the document holds as one verify, and any other value is a mismatch', async () => {
    const source = bms([
      '#EXRANK01 80',
      '#EXRANK02 80.00001',
      '#EXRANK03 120',
      '#00111:01010101',
      '#001A0:01020201',
      '#002A0:03020103',
      '#00311:01',
    ]);
    const { replay, playDocument } = await record(source, undefined);
    // The play records each change; the document drops those to a value it snaps to the one in force.
    expect(replay.chart.judgeRank.timeline!.map(({ exRankValue }) => exRankValue)).toContain(80.00001);
    expect((playDocument as { timeline: unknown[] }).timeline).toHaveLength(4);
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    const { timeline } = replay.chart.judgeRank;
    for (const index of timeline!.keys()) {
      const edited = structuredClone(replay);
      edited.chart.judgeRank.timeline![index]!.exRankValue = 200;
      expect(verifyReplayChart(edited, playDocument)).toMatchObject({ status: 'mismatch', reason: 'judge-rank' });
    }
    const added = structuredClone(replay);
    added.chart.judgeRank.timeline!.push({ timeUs: 4_800_000, exRankValue: 200 });
    expect(verifyReplayChart(added, playDocument)).toMatchObject({ status: 'mismatch', reason: 'judge-rank' });
    const cut = structuredClone(replay);
    cut.chart.judgeRank.timeline!.pop();
    expect(verifyReplayChart(cut, playDocument)).toMatchObject({ status: 'mismatch', reason: 'judge-rank' });
  });

  test('a long note and a tap of one microsecond verify on whichever lanes a lane option put them', async () => {
    // Measure 2 passes in a fraction of a microsecond, with a long note of key 2 before a tap of it.
    const lines = ['#BPM05 1e12', '#00111:01', '#00208:05000000', '#00252:02010000', '#00212:00000001'];
    const orders = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const { replay, playDocument } = await recordArranged(lines, { selection: { random1P: 'S-RANDOM' } }, `${seed}`);
      const ofKey2 = replay.chart.notes.filter((note) => (note.sourceChannel ?? note.channel) === '12');
      orders.add(ofKey2.map(({ type }) => type).join());
      expect(verifyReplayChart(replay, playDocument), `seed ${seed}`).toEqual({ status: 'verified' });
    }
    expect([...orders].sort()).toEqual(['long,normal', 'normal,long']);
  });

  test('#EXRANK changes that a very fast tempo puts in one microsecond verify by the last of them', async () => {
    const source = bms([
      '#EXRANK01 50',
      '#EXRANK02 120',
      '#BPM05 1e12',
      '#00111:01',
      '#00208:0500',
      '#002A0:02010000',
      '#00411:01',
    ]);
    const { replay, playDocument } = await record(source, undefined);
    const timeline = replay.chart.judgeRank.timeline!;
    expect(timeline.map(({ exRankValue }) => exRankValue)).toEqual([120, 50]);
    expect(timeline[1]!.timeUs).toBe(timeline[0]!.timeUs);
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });

    timeline.pop();
    expect(verifyReplayChart(replay, playDocument)).toMatchObject({
      reason: 'judge-rank',
      detail: expect.stringMatching(/^no #EXRANK change to 50 at/),
    });
  });

  test.each([
    ['a tap', '#00117:01000100'],
    ['a long note', '#00157:01010000'],
  ])('%s on a FREE ZONE column verifies unscored, and is a mismatch as a scored note', async (_name, line) => {
    const { replay, playDocument } = await record(bms(['#LNTYPE 1', '#00111:01', line]), undefined);
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    const note = replay.chart.notes.find(({ channel }) => channel === '17')!;
    expect(note.type).toBe('freezone');
    note.type = 'long';
    expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    note.type = 'normal';
    delete note.endTimeUs;
    expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
  });

  test('a replay that names another format than its chart has is a mismatch', async () => {
    const source = bms(['#DEFEXRANK 60', '#00111:01000100']);
    const bmson = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, judge_rank: 60, mode_hint: 'beat-7k' },
        sound_channels: [{ name: 'a.wav', notes: [{ x: 1, y: 960 }] }],
      }),
    );
    for (const [chart, other] of [
      [source, 'bmson'],
      [bmson, 'bms'],
    ] as const) {
      const { replay, playDocument } = await record(chart, undefined);
      expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
      // Pressed 10 ms late: PGREAT reaches 9 ms at `#DEFEXRANK 60` and 12 ms at `judge_rank` 60.
      replay.play.inputSources = [{ id: 0, kind: 'button', device: 'controller', label: 'b1' }];
      const timeUs = replay.chart.notes[0]!.timeUs + 10_000;
      replay.inputs = [{ timeUs, action: 'down', channels: ['11'], source: 0 }];
      const exScore = (): number => simulateReplay(replay, { ruleset: 'beatoraja' }).exScore;
      expect(exScore()).toBe(chart === source ? 1 : 2);
      replay.chart.sourceFormat = other;
      expect(exScore()).toBe(chart === source ? 2 : 1);
      expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'source-format' });
    }
  });

  test('a chart with a negative STOP has its format, judge rank and TOTAL compared', async () => {
    const source = bms(['#DEFEXRANK 60', '#TOTAL 200', '#STOP01 -48', '#00111:01000100', '#00209:01']);
    const { replay, playDocument } = await record(source, undefined);
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'unchecked', reason: 'timing' });
    const edits: Array<[string, (chart: ReplayChart) => void]> = [
      ['source-format', (chart) => (chart.sourceFormat = 'bmson')],
      ['judge-rank', (chart) => (chart.judgeRank.defExRank = 200)],
      ['judge-rank', (chart) => (chart.judgeRank.stageRanks = [{ timeUs: 0, rank: 4, table: 'chart' }])],
      ['total', (chart) => (chart.total = { value: 900, unit: 'absolute' })],
    ];
    for (const [reason, edit] of edits) {
      const edited = structuredClone(replay);
      edit(edited.chart);
      expect(verifyReplayChart(edited, playDocument)).toMatchObject({ status: 'mismatch', reason });
    }
  });

  test('a play whose option builds another chart has its format compared', async () => {
    const { replay, playDocument } = await record(bms(['#DEFEXRANK 60', '#00111:01000100']), undefined);
    replay.play.extraNotes = { depth: 1, scratch: false, changed: true };
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'unchecked', reason: 'assisted' });
    replay.chart.sourceFormat = 'bmson';
    expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'source-format' });
  });

  test('notes the engine plays as one on a FREE ZONE column verify', async () => {
    // `17` and `57` have an object at the same time, and `57` a start without an end.
    const source = bms(['#LNTYPE 1', '#00111:01', '#00217:01010102', '#00257:00010101']);
    const { replay, playDocument } = await record(source, undefined);
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
  });

  test.each([
    ['a mine turned into a potion', '#001D1:00000A00', 'mine', { type: 'potion', recovery: 100 }],
    ['a mine turned into a potion that refills nothing', '#001D1:00000A00', 'mine', { type: 'potion', recovery: 0 }],
    ['a potion that refills more', '#001F1:00000A00', 'potion', { recovery: 100 }],
    ['a potion turned into a mine', '#001F1:00000A00', 'potion', { type: 'mine', recovery: undefined }],
  ] as const)('%s is a mismatch', async (_name, line, type, edit) => {
    const { replay, playDocument } = await record(bms(['#00111:01', line]), undefined);
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    Object.assign(
      replay.chart.notes.find((note) => note.type === type)!,
      edit,
    );
    expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'mines' });
  });

  test('a potion added beside the mines of a mine modifier is a mismatch', async () => {
    const source = bms(['#00111:01010101', '#00112:01010101']);
    const options = { mineModifier: 'ADD_RANDOM' } as const;
    const preparedChart = preparePlaybackChart(resolveChart(source), options, 0, () => 0.05);
    const { replay, playDocument } = await record(source, undefined, { ...options, preparedChart });
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    replay.chart.notes.push({ channel: '13', type: 'potion', timeUs: 2_000_000, recovery: 100 });
    expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'mines' });
  });

  test('a bmson whose only object on a lane of 7 KEY is an end sound without a long note verifies as 5 KEY', async () => {
    const notes = [
      { x: 1, y: 960, l: 0, c: false },
      { x: 7, y: 960, l: 0, c: false, up: true },
    ];
    const source = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240 },
        sound_channels: [{ name: 'a.wav', notes }],
      }),
    );
    const { replay, playDocument } = await record(source, 'chart.bmson');
    expect(replay.chart.laneMode).toBe('5 KEY SP');
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
  });

  test('a v0.21 bmson with an absolute TOTAL verifies, and its unit is checked', async () => {
    const source = parseBmson(
      JSON.stringify({
        info: { initBPM: 120, total: 300, judgeRank: 80 },
        soundChannel: [{ name: 'a.wav', notes: [{ x: 1, y: 960, l: 0, c: false }] }],
      }),
    );
    const { replay, playDocument } = await record(source, 'chart.bmson');
    expect(replay.chart).toMatchObject({ total: { value: 300, unit: 'absolute' } });
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    replay.chart.total = { value: 400, unit: 'absolute' };
    expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'total' });
    replay.chart.total = { value: 300, unit: 'percent' };
    expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'total' });
  });

  test.each(['ADD_LN', 'ADD_CN', 'ADD_HCN', 'ADD_ALL', 'LEGACY', 'REMOVE'] as const)(
    'a play under long-note modifier %s verifies with the notes the modifier may change',
    async (longNoteModifier) => {
      // A long note ending on ZZ and taps: ADD generates long notes on taps, REMOVE takes the tail away, and LEGACY
      // leaves this chart, which has no charge note, alone.
      const source = bms(['#LNOBJ ZZ', '#00111:01000100', '#00212:0101', '#00313:0100ZZ00']);
      const options = { longNoteModifier, longNoteRate: 1 };
      const preparedChart = preparePlaybackChart(resolveChart(source), options, 0, () => 0);
      const { replay, playDocument } = await record(source, undefined, { ...options, preparedChart });
      expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
      const changed = replay.chart.notes.filter((note) => note.generatedLongNote === true || note.tailRemoved === true);
      expect(changed.length > 0).toBe(longNoteModifier !== 'LEGACY');

      const moved = structuredClone(replay);
      moved.chart.notes[0]!.timeUs += 5_000;
      expect(verifyReplayChart(moved, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
      // The marks on the notes decide whether the play ranks as assisted, so a replay cannot leave one out.
      if (changed.length > 0) {
        const understated = structuredClone(replay);
        for (const note of understated.chart.notes) {
          delete note.generatedLongNote;
          delete note.tailRemoved;
        }
        expect(verifyReplayChart(understated, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
      }
    },
  );

  test('a generated long note may end in the microsecond it starts in', async () => {
    // Measure 1 passes in a fraction of a microsecond, so the note on it is held to a row at the same recorded time.
    const source = bms([
      '#BPM01 1e12',
      '#BPM02 150',
      '#00108:01',
      '#00208:02',
      '#00111:01',
      '#00112:0001',
      '#00211:01',
    ]);
    const options = { longNoteModifier: 'ADD_LN' as const, longNoteRate: 1 };
    const preparedChart = preparePlaybackChart(resolveChart(source), options, 0, () => 0);
    const { replay, playDocument } = await record(source, undefined, { ...options, preparedChart });
    const read = parseReplay(serializeReplay(replay));
    expect(read.chart.notes.some((note) => note.generatedLongNote === true && note.endTimeUs === note.timeUs)).toBe(
      true,
    );
    expect(verifyReplayChart(read, playDocument)).toEqual({ status: 'verified' });
  });

  // BPM GUIDE and a constant scroll assist only a play whose BPM changes, so a replay cannot tell another range.
  test('the BPM range is the one the chart runs through', async () => {
    const source = bms(['#BPM01 133.333', '#00108:0001', '#00211:01']);
    const { replay, playDocument } = await record(source, undefined);
    expect(replay.chart.bpmRange).toEqual({ min: 133.333, max: 150 });
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    for (const bpmRange of [{ min: 150, max: 150 }, { min: 133.333, max: 151 }, undefined]) {
      const edited = { ...replay, chart: { ...replay.chart, bpmRange } };
      expect(verifyReplayChart(edited, playDocument)).toMatchObject({ status: 'mismatch', reason: 'bpm-range' });
    }
  });

  test.each<[string, string[], boolean]>([
    ['a BPM change', ['#BPM01 133.333', '#00108:0001'], true],
    ['a STOP', ['#STOP01 96', '#00109:0001'], true],
    ['a SCROLL change', ['#SCROLL01 2', '#001SC:0001'], true],
    ['a BPM and a SCROLL at the start only', ['#BPM01 133.333', '#SCROLL01 2', '#00008:01', '#000SC:01'], false],
    ['the BPM it had already', ['#BPM01 150', '#00108:0001'], false],
    ['nothing', [], false],
  ])('scroll REMOVE says whether it took anything out of a chart with %s', async (_name, lines, changed) => {
    const source = bms([...lines, '#00211:01']);
    const options = { scrollModifier: 'REMOVE' as const };
    const preparedChart = preparePlaybackChart(resolveChart(source), options, 0, () => 0);
    const { replay, playDocument } = await record(source, undefined, { ...options, preparedChart });
    expect(replay.play.scroll).toEqual({ modifier: 'REMOVE', changed });
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    // Hiding a change takes the assist off the play; naming one the chart lacks only adds it.
    replay.play.scroll = { modifier: 'REMOVE', changed: !changed };
    expect(verifyReplayChart(replay, playDocument)).toMatchObject(
      changed ? { status: 'mismatch', reason: 'scroll' } : { status: 'verified' },
    );
  });

  // The document writes both values as one fraction and drops the change, which the player's build counted.
  test.each([
    ['BPM', ['#BPM01 150.001', '#00108:0001']],
    ['SCROLL', ['#SCROLL01 1.000001', '#001SC:0001']],
  ])('scroll REMOVE may count a change of %s that the document snaps away', async (_name, lines) => {
    const source = bms([...lines, '#00211:01']);
    const options = { scrollModifier: 'REMOVE' as const };
    const preparedChart = preparePlaybackChart(resolveChart(source), options, 0, () => 0);
    const { replay, playDocument } = await record(source, undefined, { ...options, preparedChart });
    expect(replay.play.scroll).toEqual({ modifier: 'REMOVE', changed: true });
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
  });

  test('scroll REMOVE cannot hide a change before the first branch the play took, nor is one behind it known', async () => {
    const source = bms(['#BPM01 133.333', '#00108:0001', '#00211:01']);
    const options = { scrollModifier: 'REMOVE' as const };
    const preparedChart = preparePlaybackChart(resolveChart(source), options, 0, () => 0);
    const { replay, playDocument } = await record(source, undefined, { ...options, preparedChart });
    replay.play.scroll = { modifier: 'REMOVE', changed: false };
    const branchAt = (timeUs: number) => ({
      ...replay,
      chart: { ...replay.chart, conditionalBlocks: [{ timeUs, branch: 1, defaultBranch: 0 }] },
    });
    // The BPM changes in the middle of measure 1, at 2.4 s.
    expect(verifyReplayChart(branchAt(3_000_000), playDocument)).toMatchObject({
      status: 'mismatch',
      reason: 'scroll',
    });
    expect(verifyReplayChart(branchAt(1_000_000), playDocument)).toEqual({
      status: 'unchecked',
      reason: 'conditional',
    });
  });

  test('LEGACY removes the tails of charge notes only', async () => {
    const source = bms(['#LNOBJ ZZ', '#LNMODE 2', '#00111:0100ZZ00', '#00212:0101']);
    const options = { longNoteModifier: 'LEGACY' as const };
    const preparedChart = preparePlaybackChart(resolveChart(source), options, 0, () => 0);
    const { replay, playDocument } = await record(source, undefined, { ...options, preparedChart });
    expect(replay.chart.notes.filter((note) => note.tailRemoved === true)).toHaveLength(1);
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    // A tap of the chart is not a long note the modifier shortened.
    const tap = replay.chart.notes.find((note) => note.tailRemoved !== true)!;
    tap.tailRemoved = true;
    expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
  });

  test('a generated long note must be flagged, in the modifier\u2019s mode and clear of the next note', async () => {
    const source = bms(['#00111:01000100', '#00212:0101', '#00411:01', '#00412:01']);
    const options = { longNoteModifier: 'ADD_CN' as const, longNoteRate: 1 };
    const preparedChart = preparePlaybackChart(resolveChart(source), options, 0, () => 0);
    const { replay, playDocument } = await record(source, undefined, { ...options, preparedChart });
    // A generated long note with another note after it on its lane.
    const index = replay.chart.notes.findIndex(
      (note) =>
        note.generatedLongNote === true &&
        replay.chart.notes.some((later) => later.channel === note.channel && later.timeUs > note.timeUs),
    );
    expect(index).toBeGreaterThanOrEqual(0);
    const edit = (change: (note: BeMusicReplay['chart']['notes'][number]) => void) => {
      const edited = structuredClone(replay);
      change(edited.chart.notes[index]!);
      return verifyReplayChart(edited, playDocument);
    };
    // Unflagged, it would not count as a charge note the modifier generated (an assist).
    expect(edit((note) => delete note.generatedLongNote)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    expect(edit((note) => (note.lnMode = 1))).toMatchObject({ status: 'mismatch', reason: 'notes' });
    expect(edit((note) => (note.endTimeUs = note.timeUs + 60_000_000))).toMatchObject({
      status: 'mismatch',
      reason: 'notes',
    });
  });

  test('a chart that names no long-note mode may be played in another, a chart that names one may not', async () => {
    const open = bms(['#LNOBJ ZZ', '#00111:0100ZZ00', '#00212:0101']);
    // beatoraja's LN MODE (and a course's long-note constraint) set the mode on the chart that is played.
    const asChargeNotes = (chart: BeMusicJSON) => ({
      ...chart,
      metadata: { ...chart.metadata, lnMode: 2 as const },
    });
    const { replay, playDocument } = await record(open, undefined, {}, 'beatoraja', asChargeNotes);
    expect(replay.chart.lnMode).toBe(2);
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });

    const named = bms(['#LNOBJ ZZ', '#LNMODE 2', '#00111:0100ZZ00', '#00212:0101']);
    const recorded = await record(named, undefined, {}, 'beatoraja');
    expect(verifyReplayChart(recorded.replay, recorded.playDocument)).toEqual({ status: 'verified' });
    recorded.replay.chart.lnMode = 1;
    for (const note of recorded.replay.chart.notes) delete note.lnMode;
    expect(verifyReplayChart(recorded.replay, recorded.playDocument)).toMatchObject({
      status: 'mismatch',
      reason: 'notes',
    });
  });

  test('a mine modifier may add mines among the chart\u2019s, or remove the number it reports', async () => {
    const source = bms(['#00111:01000100', '#00212:0101', '#001D3:00010000', '#002D4:0100']);
    const added = { mineModifier: 'ADD_RANDOM' as const };
    const addedChart = preparePlaybackChart(resolveChart(source), added, 0, () => 0.99);
    const adding = await record(source, undefined, { ...added, preparedChart: addedChart });
    expect(adding.replay.chart.notes.filter((note) => note.type === 'mine').length).toBeGreaterThan(2);
    expect(verifyReplayChart(adding.replay, adding.playDocument)).toEqual({ status: 'verified' });
    // The chart's own mines stay where they are.
    const withoutCharted = structuredClone(adding.replay);
    // `#001D3:00010000` at 150 BPM: the second quarter of measure 1.
    const charted = withoutCharted.chart.notes.findIndex(
      (note) => note.type === 'mine' && note.channel === '13' && note.timeUs === 2_000_000,
    );
    expect(charted).toBeGreaterThanOrEqual(0);
    withoutCharted.chart.notes.splice(charted, 1);
    expect(verifyReplayChart(withoutCharted, adding.playDocument)).toMatchObject({
      status: 'mismatch',
      reason: 'mines',
    });

    const removed = { mineModifier: 'REMOVE' as const };
    const removedChart = preparePlaybackChart(resolveChart(source), removed, 0, () => 0);
    const removing = await record(source, undefined, { ...removed, preparedChart: removedChart });
    expect(removing.replay.play.mines).toEqual({ modifier: 'REMOVE', removed: 2 });
    expect(verifyReplayChart(removing.replay, removing.playDocument)).toEqual({ status: 'verified' });
    // Reporting no removal would keep the play off the assisted board.
    removing.replay.play.mines = { modifier: 'REMOVE', removed: 0 };
    expect(verifyReplayChart(removing.replay, removing.playDocument)).toMatchObject({
      status: 'mismatch',
      reason: 'mines',
    });
  });

  test("mine REMOVE also counts the mines an option added, and never fewer than the chart's", async () => {
    const source = bms(['#00111:0101', '#002D2:0A000B00', '#00311:01']);
    const options = { mineModifier: 'REMOVE' as const, lr2Mania: { addMines: 100, seed: '5' } };
    const { replay, playDocument } = await record(source, undefined, options);
    const mines = replay.play.mines as Extract<typeof replay.play.mines, { modifier: 'REMOVE' }>;
    expect(mines.removed).toBeGreaterThan(2);
    expect(replay.chart.notes.filter((note) => note.type === 'mine')).toEqual([]);
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    replay.play.mines = { modifier: 'REMOVE', removed: 1 };
    expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'mines' });
  });

  test('a replay holds the mines of its chart, without those a note takes the place of', async () => {
    // One mine on a tap, three inside a long note and at its end, two at one place, and one that stands alone.
    const source = bms([
      '#LNTYPE 1',
      '#00111:01',
      '#001D1:0A',
      '#00252:01000100',
      '#002D2:0A0A0A00',
      '#003D3:0A',
      '#003D3:0B',
      '#00511:01',
      '#005D2:0A',
    ]);
    const play = async (keepCoveredMines: boolean, mineModifier?: 'REMOVE') => {
      const options = mineModifier === undefined ? {} : { mineModifier };
      const preparedChart = preparePlaybackChart(resolveChart(source, { keepCoveredMines }), options, 0, () => 0);
      return await record(source, undefined, { ...options, preparedChart });
    };
    const minesOf = (replay: BeMusicReplay) => replay.chart.notes.filter((note) => note.type === 'mine');
    const mismatch = { status: 'mismatch', reason: 'mines' };
    const { replay, playDocument } = await play(false);
    expect(minesOf(replay)).toHaveLength(2);
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    // The mine that stands alone has to be there.
    const without = structuredClone(replay);
    without.chart.notes.splice(without.chart.notes.indexOf(minesOf(without).at(-1)!), 1);
    expect(verifyReplayChart(without, playDocument)).toMatchObject(mismatch);
    // One where the chart has none is no mine of the chart, and neither is one a note hides.
    const added = structuredClone(replay);
    const alone = minesOf(added).at(-1)!;
    added.chart.notes.push({ ...alone, timeUs: alone.timeUs + 250_000 });
    expect(verifyReplayChart(added, playDocument)).toMatchObject(mismatch);
    const covered = await play(true);
    expect(minesOf(covered.replay)).toHaveLength(7);
    expect(verifyReplayChart(covered.replay, covered.playDocument)).toMatchObject(mismatch);
    // Mine REMOVE counts the mines the play had.
    const removing = await play(false, 'REMOVE');
    expect(removing.replay.play.mines).toEqual({ modifier: 'REMOVE', removed: 2 });
    expect(verifyReplayChart(removing.replay, removing.playDocument)).toEqual({ status: 'verified' });
    for (const removed of [1, 3]) {
      removing.replay.play.mines = { modifier: 'REMOVE', removed };
      expect(verifyReplayChart(removing.replay, removing.playDocument)).toMatchObject(mismatch);
    }
  });

  test.each([
    ['AUTO SCRATCH', { autoScratch: true }, 'lr2'],
    ['a judge window override', { judgeWindowMs: 40 }, 'lr2'],
    [
      'a custom judge',
      {
        customJudge: {
          keyPerfectGreat: 400,
          keyGreat: 400,
          keyGood: 400,
          scratchPerfectGreat: 400,
          scratchGreat: 400,
          scratchGood: 400,
          longNoteMargin: 0,
        },
      },
      'beatoraja',
    ],
  ] as const)('an assisted play with %s is still checked', async (_name, options, ruleset) => {
    const source = bms(['#RANK 1', '#TOTAL 260', '#00111:01000100', '#00116:0101', '#00212:0101']);
    const { replay, playDocument } = await record(source, undefined, options, ruleset);
    expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    replay.chart.notes.at(-1)!.timeUs += 5_000;
    expect(verifyReplayChart(replay, playDocument)).toMatchObject({ status: 'mismatch', reason: 'notes' });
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
      replay.chart.notes.push({ channel: '15', type: 'normal', timeUs: 1_000_000 });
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

    test('a long note cut to a tap or shortened is a mismatch', async () => {
      for (const edit of [
        (note: BeMusicReplay['chart']['notes'][number]) => {
          note.type = 'normal';
          delete note.endTimeUs;
          delete note.lnMode;
        },
        (note: BeMusicReplay['chart']['notes'][number]) => {
          note.endTimeUs! -= 50_000;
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

    test('a wider judge rank is a mismatch, as a #RANK or a #DEFEXRANK', async () => {
      const first = await recorded();
      first.replay.chart.judgeRank.rank = { value: 3, unit: 'index' };
      expect(verifyReplayChart(first.replay, first.playDocument)).toMatchObject({ reason: 'judge-rank' });
      const second = await recorded();
      second.replay.chart.judgeRank.defExRank = 200;
      expect(verifyReplayChart(second.replay, second.playDocument)).toMatchObject({ reason: 'judge-rank' });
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
      replay.chart.total = { value: 900, unit: 'absolute' };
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

  test.each(['TWO-PLAYER', 'COUPLE'] as const)(
    'a %s play of a chart for one player is left unchecked, one of a chart for two sides is compared',
    async (battleMode) => {
      const play = async (lines: readonly string[]) => {
        const source = bms(lines);
        const preparedChart = preparePlaybackChart(resolveChart(source), { battleMode }, 0, () => 0);
        return await record(source, undefined, { battleMode, preparedChart });
      };
      const single = await play(['#00111:0101', '#00118:01']);
      expect(single.replay.play.battle).toMatchObject({ mode: battleMode, sourceVariant: '7' });
      expect(verifyReplayChart(single.replay, single.playDocument)).toEqual({
        status: 'unchecked',
        reason: 'assisted',
      });
      const double = await play(['#00111:0101', '#00118:01', '#00121:01', '#00128:01']);
      expect(double.replay.play.battle).toMatchObject({ mode: battleMode, sourceVariant: '14' });
      expect(verifyReplayChart(double.replay, double.playDocument)).toEqual({ status: 'verified' });
    },
  );

  test('a play with an option that builds another chart and a NONSTOP play are left unchecked', async () => {
    const { replay, playDocument } = await record(bms(['#00111:0101']), undefined);
    replay.chart.notes = [];
    const extraNotes = { depth: 1, scratch: false, changed: true };
    expect(verifyReplayChart({ ...replay, play: { ...replay.play, extraNotes } }, playDocument)).toEqual({
      status: 'unchecked',
      reason: 'assisted',
    });
    expect(
      verifyReplayChart({ ...replay, play: { ...replay.play, course: { kind: 'nonstop' } } }, playDocument),
    ).toEqual({ status: 'unchecked', reason: 'nonstop' });
  });
});

describe('verifyReplayChart of a NONSTOP play', () => {
  const bmsStage = bms([
    '#RANK 1',
    '#TOTAL 260',
    '#STOP01 96',
    '#LNOBJ ZZ',
    '#00102:0.75',
    '#00111:01000100',
    '#00112:0100ZZ00',
    '#00109:00000100',
    '#002D4:000A0000',
    '#00316:0101',
  ]);
  const bmsonStage = parseBmson(
    JSON.stringify({
      version: '1.0.0',
      info: { init_bpm: 128, resolution: 240, judge_rank: 60, mode_hint: 'beat-7k' },
      lines: [0, 960, 1680, 2640, 3600].map((y) => ({ y })),
      stop_events: [{ y: 1200, duration: 100 }],
      sound_channels: [
        {
          name: 'a.wav',
          notes: [
            { x: 1, y: 960, l: 1000, t: 2 },
            { x: 2, y: 1200, l: 480, t: 3 },
            { x: 3, y: 2640 },
            { x: 1, y: 2700, l: 77, t: 1 },
          ],
        },
      ],
    }),
  );
  const lrxStage = parseLRX({
    lrs:
      '<LRS><sound id="0" filename="a.wav" /><n c="301" s="0" p="128" /><n c="300" s="0" /><n c="300" s="1440" />' +
      '<n c="1" s="480" e="2017" p="0" /><n c="2" s="960" p="0" /><n c="3" s="1500" e="1600" p="0" /></LRS>',
  });

  /** Records a play of `stages` stitched into one chart, with what the server rebuilds of that chart. */
  async function recordNonstop(
    stages: readonly BeMusicJSON[],
    connection: 'cut' | 'fade-fit' = 'cut',
    {
      constraints = [],
      longNoteMode = 1,
      ...extra
    }: Parameters<typeof runRecordedPlay>[3] & { constraints?: CourseConstraint[]; longNoteMode?: 1 | 2 | 3 } = {},
  ) {
    const prepared = prepareNonstopCourse(
      stages.map((chart) => ({ chart })),
      { constraints, connections: stages.slice(1).map(() => connection), placement: 'intended', random: () => 0 },
    );
    if (!prepared.ok) throw new Error(prepared.reason);
    const { chart, map } = prepared.course;
    const recorded = await record(
      chart,
      undefined,
      { course: { kind: 'nonstop' }, stageRanks: map.stageRanks, ...extra },
      'lr2',
      (played) => applyUndefinedLongNoteMode(played, longNoteMode),
    );
    return { ...recorded, stitched: { chart, stageRanks: map.stageRanks } };
  }

  test.each([
    ['BMS stages', [bmsStage, bmsStage, bmsStage]],
    ['a BMS stage and a bmson one', [bmsStage, bmsonStage]],
    ['a bmson stage and a BMS one', [bmsonStage, bmsStage]],
    ['bmson stages', [bmsonStage, bmsonStage]],
    ['LRX stages', [lrxStage, lrxStage]],
  ])('%s verify with the rebuilt chart, and are left unchecked without it', async (_name, stages) => {
    for (const connection of ['cut', 'fade-fit'] as const) {
      const { replay, playDocument, stitched } = await recordNonstop(stages, connection);
      expect(replay.chart.notes.some(({ type }) => type === 'long')).toBe(true);
      expect(verifyReplayChart(replay, playDocument, stitched)).toEqual({ status: 'verified' });
      expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'unchecked', reason: 'nonstop' });
    }
  });

  const edits: Array<[string, ReplayChartMismatchReason, (chart: BeMusicReplay['chart']) => void]> = [
    ['another source format', 'source-format', (chart) => (chart.sourceFormat = 'bms')],
    ['a wider opening rank', 'judge-rank', (chart) => (chart.judgeRank.rank = { value: 120, unit: 'percent' })],
    [
      'a #DEFEXRANK for a judge_rank',
      'judge-rank',
      (chart) => (chart.judgeRank = { ...chart.judgeRank, defExRank: 60 }),
    ],
    ['no stage ranks', 'judge-rank', (chart) => delete chart.judgeRank.stageRanks],
    ['a wider stage rank', 'judge-rank', (chart) => (chart.judgeRank.stageRanks!.at(-1)!.rank = 3)],
    ['a stage rank of another table', 'judge-rank', (chart) => (chart.judgeRank.stageRanks!.at(-1)!.table = 'bmson')],
    ['a later stage rank', 'judge-rank', (chart) => (chart.judgeRank.stageRanks!.at(-1)!.timeUs += 1)],
    ['another TOTAL', 'total', (chart) => (chart.total = { value: 900, unit: 'absolute' })],
    ['a note left out', 'notes', (chart) => chart.notes.pop()],
    ['a moved note', 'notes', (chart) => (chart.notes[0]!.timeUs += 1000)],
    ['a note moved by less than the document can tell', 'notes', (chart) => (chart.notes[0]!.timeUs += 20)],
    ['a #CONDITIONAL block', 'notes', (chart) => (chart.conditionalBlocks = [])],
  ];
  test.each(edits)('%s is a mismatch', async (_name, reason, edit) => {
    const { replay, playDocument, stitched } = await recordNonstop([bmsonStage, bmsStage]);
    expect(replay.chart.judgeRank.stageRanks!.at(-1)).toMatchObject({ rank: 1, table: 'chart' });
    edit(replay.chart);
    expect(verifyReplayChart(replay, playDocument, stitched)).toMatchObject({ status: 'mismatch', reason });
  });

  // The document rounds both positions to the same one, and has no mine where a long note is.
  test.each(['OFF', 'REMOVE'] as const)(
    'a mine right behind the end of a long note of the stage before is known, mines %s',
    async (mineModifier) => {
      const before = bms(['#BPM 173', '#LNMODE 2', '#LNTYPE 1', '#00011:01', '#00152:00000001', '#00252:00010000']);
      const after = bms(['#BPM 120', '#LNMODE 1', '#00011:01', '#000D2:0A0A0A0A', '#00111:01']);
      const { replay, playDocument, stitched } = await recordNonstop([before, after], 'fade-fit', { mineModifier });
      expect((playDocument as { mines: unknown[] }).mines).toHaveLength(2);
      expect(resolveChart(stitched.chart).mines).toHaveLength(3);
      expect(verifyReplayChart(replay, playDocument, stitched)).toEqual({ status: 'verified' });

      const { chart, play } = replay;
      expect(chart.notes.filter(({ type }) => type === 'mine')).toHaveLength(mineModifier === 'REMOVE' ? 0 : 3);
      if (mineModifier === 'REMOVE') play.mines = { modifier: 'REMOVE', removed: 2 };
      else {
        const first = chart.notes.findIndex(({ type }) => type === 'mine');
        chart.notes.splice(first, 1);
      }
      expect(verifyReplayChart(replay, playDocument, stitched)).toMatchObject({ status: 'mismatch', reason: 'mines' });
    },
  );

  describe('a potion of a stage', () => {
    const potionStage = bms(['#BPM 173', '#00111:01', '#001F1:000A', '#001D1:000A', '#001D2:0A', '#002F2:0014']);
    const isPotion = ({ type }: ReplayNote): boolean => type === 'potion';

    test.each([
      ['first', 'OFF'],
      ['second', 'OFF'],
      ['first', 'REMOVE'],
      ['second', 'REMOVE'],
    ] as const)('is known in the %s stage, mines %s', async (place, mineModifier) => {
      const stages = place === 'first' ? [potionStage, bmsStage] : [bmsStage, potionStage];
      for (const connection of ['cut', 'fade-fit'] as const) {
        const { replay, playDocument, stitched } = await recordNonstop(stages, connection, { mineModifier });
        expect(replay.chart.notes.filter(isPotion).map(({ recovery }) => recovery)).toEqual([10, 40]);
        expect(verifyReplayChart(replay, playDocument, stitched)).toEqual({ status: 'verified' });
      }
    });

    const potionEdits: Array<[string, (chart: ReplayChart) => void]> = [
      ['left out', (chart) => chart.notes.splice(chart.notes.findIndex(isPotion), 1)],
      ['moved', (chart) => (chart.notes.find(isPotion)!.timeUs += 100_000)],
      ['that refills more', (chart) => (chart.notes.find(isPotion)!.recovery = 100)],
      ['on another lane', (chart) => (chart.notes.find(isPotion)!.channel = '13')],
      [
        'turned into a mine',
        (chart) => Object.assign(chart.notes.find(isPotion)!, { type: 'mine', recovery: undefined }),
      ],
      ['added', (chart) => chart.notes.push({ channel: '13', type: 'potion', timeUs: 2_000_000, recovery: 100 })],
    ];
    test.each(potionEdits)('%s is a mismatch', async (_name, edit) => {
      const { replay, playDocument, stitched } = await recordNonstop([potionStage, bmsStage]);
      edit(replay.chart);
      expect(verifyReplayChart(replay, playDocument, stitched)).toMatchObject({ status: 'mismatch', reason: 'mines' });
    });
  });

  test('two mines at the end of a long note, one of which the document leaves out, are both known', async () => {
    // At BPM 99999 the second mine is half a millisecond behind the first, which stands on the note's end.
    const before = bms(['#LNMODE 3', '#LNTYPE 1', '#00153:0000000000000202']);
    const after = bms([
      '#BPM 130.5',
      '#LNTYPE 2',
      '#BPM05 99999',
      '#BPM06 150',
      '#00316:0004000000',
      '#00452:02000000',
      '#004D2:00ZZ0200',
      '#00408:00050600',
    ]);
    const { replay, playDocument, stitched } = await recordNonstop([before, after]);
    expect((playDocument as { mines: unknown[] }).mines).toHaveLength(1);
    expect(replay.chart.notes.filter(({ type }) => type === 'mine')).toHaveLength(2);
    expect(verifyReplayChart(replay, playDocument, stitched)).toEqual({ status: 'verified' });
  });

  // A long note of a microsecond has no end in the document.
  test.each(['OFF', 'LEGACY', 'REMOVE'] as const)(
    'a long note too short for the document keeps its mode checked, long notes %s',
    async (longNoteModifier) => {
      const stage = (bpm: string) =>
        bms(['#LNMODE 3', '#LNTYPE 1', `#BPM05 ${bpm}`, '#00211:01', '#00365:00000202', '#00308:00000500']);
      const options = { longNoteModifier };
      // This one has no length at all, and plays as a tap.
      const tap = await recordNonstop([stage('1000000000000'), bmsStage], 'cut', options);
      expect(verifyReplayChart(tap.replay, tap.playDocument, tap.stitched)).toEqual({ status: 'verified' });

      const { replay, playDocument, stitched } = await recordNonstop([stage('1000000'), bmsStage], 'cut', options);
      const notes = (playDocument as { notes: Array<{ lane: string; end?: unknown }> }).notes;
      expect(notes.find(({ lane }) => lane === '25')!.end).toBeUndefined();
      expect(verifyReplayChart(replay, playDocument, stitched)).toEqual({ status: 'verified' });

      const short = replay.chart.notes.find(({ channel }) => channel === '25')!;
      if (longNoteModifier === 'OFF') short.lnMode = 1;
      else if (longNoteModifier === 'LEGACY') short.lnMode = 2;
      else delete short.tailRemoved;
      expect(verifyReplayChart(replay, playDocument, stitched)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    },
  );

  test('a long note that ends right where a STOP starts does not last as long as the STOP', async () => {
    // At BPM 1e6 it takes 30 microseconds, less than the stitched chart tells apart.
    const tempo = ['#BPM 130', '#BPM05 1e6', '#BPM06 150', '#STOP01 48', '#00408:00050600', '#00409:00000100'];
    const longNote = `#00456:${'00'.repeat(6)}010001${'00'.repeat(7)}`;
    const stage = bms([...tempo, '#LNMODE 2', longNote, '#00511:01']);
    const { replay, playDocument, stitched } = await recordNonstop([stage]);
    expect(stitched.chart.sourceFormat).toBe('bmson');
    expect(replay.chart.notes.map(({ channel, type }) => [channel, type])).toEqual([
      ['16', 'normal'],
      ['11', 'normal'],
    ]);
    expect(verifyReplayChart(replay, playDocument, stitched)).toEqual({ status: 'verified' });
  });

  describe('long-note modes', () => {
    const longNotes = (...lines: string[]) => bms([...lines, '#LNTYPE 1', '#00111:01', '#00251:0100010001000100']);
    const open = longNotes();
    const namesLN = longNotes('#LNMODE 1');
    const namesCN = longNotes('#LNMODE 2');
    const courses: Array<[string, BeMusicJSON[], CourseConstraint[]]> = [
      ['stages that name none', [open, open], []],
      ['stages that name LN', [namesLN, namesLN], []],
      ['stages that name LN and none', [namesLN, open], []],
      ['stages that name CN and none', [namesCN, open], []],
      ['a bmson stage and one that names none', [bmsonStage, open], []],
      ['a course that asks for LN', [open, open], ['ln']],
      ['a course that asks for CN', [open, namesLN], ['cn']],
    ];

    test.each(courses)('%s verify under every LN MODE', async (_name, stages, constraints) => {
      for (const longNoteMode of [1, 2, 3] as const) {
        for (const extra of [
          {},
          { longNoteOverride: 'FORCE_HCN' },
          { longNoteModifier: 'LEGACY' },
          { longNoteModifier: 'REMOVE' },
        ] as const) {
          const played = await recordNonstop(stages, 'cut', { constraints, longNoteMode, ...extra });
          expect(verifyReplayChart(played.replay, played.playDocument, played.stitched)).toEqual({
            status: 'verified',
          });
        }
      }
    });

    // The document does not say how such a chart runs, so its timed facts stay unchecked. The stitched chart does.
    const reverses = (...lines: string[]) =>
      bms([...lines, '#LNTYPE 1', '#BPM01 -150', '#00111:01', '#00251:0100010001000100', '#00408:01', '#00511:01']);

    test.each<[string, BeMusicJSON[]]>([
      ['the first stage', [reverses('#LNMODE 1'), namesLN]],
      ['the last stage', [namesLN, reverses('#LNMODE 1')]],
      ['a stage that names no mode', [namesLN, reverses()]],
    ])('are checked when %s has a negative BPM', async (_name, stages) => {
      for (const longNoteMode of [1, 2, 3] as const) {
        const { replay, playDocument, stitched } = await recordNonstop(stages, 'cut', { longNoteMode });
        expect(verifyReplayChart(replay, playDocument, stitched)).toEqual({ status: 'unchecked', reason: 'timing' });
        claim(replay.chart, 2);
        expect(verifyReplayChart(replay, playDocument, stitched)).toMatchObject({
          status: 'mismatch',
          reason: 'notes',
        });
      }
    });

    test('a long note marked as one LEGACY took the tail of keeps its claimed mode checked', async () => {
      const stages = [namesCN, reverses('#LNMODE 2')];
      const { replay, playDocument, stitched } = await recordNonstop(stages, 'cut', {});
      expect(verifyReplayChart(replay, playDocument, stitched)).toEqual({ status: 'unchecked', reason: 'timing' });
      replay.play.longNotes = { modifier: 'LEGACY' };
      claim(replay.chart, 1);
      for (const note of replay.chart.notes) if (note.type === 'long') note.tailRemoved = true;
      expect(verifyReplayChart(replay, playDocument, stitched)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    });

    /** Claims `mode` for the long notes `where` picks. */
    const claim = (chart: ReplayChart, mode: 1 | 2 | 3 | 4, where: (index: number) => boolean = () => true) =>
      chart.notes.filter(({ type }) => type === 'long').forEach((note, index) => where(index) && (note.lnMode = mode));

    test.each<[string, BeMusicJSON[], CourseConstraint[], (chart: ReplayChart) => void]>([
      ['the LNs of stages that name LN as CNs', [namesLN, namesLN], [], (chart) => claim(chart, 2)],
      ['the LNs of a course that asks for LN as CNs', [open, open], ['ln'], (chart) => claim(chart, 2)],
      ['the LNs of one stage that names LN as CNs', [namesLN, open], [], (chart) => claim(chart, 2)],
      ['notes no stage names in two modes', [open, open], [], (chart) => claim(chart, 2, (index) => index > 1)],
      ['notes no stage names as HLNs', [open, open], [], (chart) => claim(chart, 4)],
      ['the CNs of a stage as LNs', [namesCN, open], [], (chart) => claim(chart, 1)],
      [
        'LNs as CNs whose tails LEGACY removed',
        [namesLN, namesLN],
        [],
        (chart) => {
          chart.lnMode = 2;
          for (const note of chart.notes) {
            if (note.type !== 'long') continue;
            note.type = 'normal';
            note.tailRemoved = true;
            delete note.endTimeUs;
            delete note.lnMode;
          }
        },
      ],
    ])('a claim of %s is a mismatch', async (name, stages, constraints, edit) => {
      const { replay, playDocument, stitched } = await recordNonstop(stages, 'cut', { constraints });
      edit(replay.chart);
      if (name.includes('LEGACY')) replay.play.longNotes = { modifier: 'LEGACY' };
      expect(verifyReplayChart(replay, playDocument, stitched)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    });
  });
});

describe('verifyReplayChart with the Long Note Override', () => {
  const source = bms(['#LNTYPE 1', '#LNMODE 2', '#WAV01 a.wav', '#00151:0101', '#00152:0101', '#00213:01']);

  test.each(['lr2', 'beatoraja', 'dx', 'plugout'] as const)(
    'a forced play under %s matches its chart',
    async (ruleset) => {
      const { replay, playDocument } = await record(source, undefined, { longNoteOverride: 'FORCE_LN' }, ruleset);
      expect(replay.play).toMatchObject({ longNoteOverride: 'FORCE_LN' });
      expect(verifyReplayChart(replay, playDocument)).toEqual({ status: 'verified' });
    },
  );

  test('a replay that hides or misstates the override does not match', async () => {
    const { replay, playDocument } = await record(source, undefined, { longNoteOverride: 'FORCE_LN' });
    const edited = (edit: (copy: BeMusicReplay) => void) => {
      const copy = structuredClone(replay);
      edit(copy);
      return verifyReplayChart(copy, playDocument).status;
    };
    expect(edited((copy) => delete copy.play.longNoteOverride)).toBe('mismatch');
    expect(edited((copy) => (copy.play.longNoteOverride = 'FORCE_HCN'))).toBe('mismatch');
    // Dropping the recorded source kinds leaves LNs the chart does not have.
    expect(edited((copy) => copy.chart.notes.forEach((note) => delete note.sourceLNMode))).toBe('mismatch');
  });
});

describe('verifyReplayChart with #CONDITIONAL', () => {
  const CONDITIONAL = [
    '#WAV01 a.wav',
    '#00111:01010101',
    '#CONDITIONAL 3',
    '#WHEN MISS>=4',
    '#00311:0101',
    '#00312:01',
    '#DEFAULT',
    '#00311:01',
    '#ENDCONDITIONAL',
  ];

  async function recordMissing(lines: string[], options: Parameters<typeof runRecordedPlay>[3] = {}) {
    const source = bms(lines);
    const { chart, randomDraws, conditionalChart } = resolvePlayChart(source, {
      random: () => 0,
      conditionalBranches: true,
    });
    const { replay } = await runRecordedPlay(chart, [], 'lr2', {
      randomDraws,
      conditionalChart,
      recordReplay: { sourceChart: source },
      ...options,
    });
    return {
      replay: parseReplay(serializeReplay(replay)),
      document: JSON.parse(JSON.stringify(createPlayFingerprintDocument(chart, { chartPath: undefined }))),
    };
  }

  test('mine REMOVE counts the mines of the branches taken, of which the document lists the #DEFAULT ones', async () => {
    const lines = [
      '#001D2:0A',
      ...CONDITIONAL.map((line) => line.replace('>=4', '>=5').replace('#00312:01', '#003D4:0A0B')),
    ];
    const { replay, document } = await recordMissing(lines, { mineModifier: 'REMOVE' });
    expect(replay.play.mines).toEqual({ modifier: 'REMOVE', removed: 1 });
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'verified' });
    // As replays counted before: the mines of every branch.
    replay.play.mines = { modifier: 'REMOVE', removed: 3 };
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'verified' });
    replay.play.mines = { modifier: 'REMOVE', removed: 0 };
    expect(verifyReplayChart(replay, document)).toMatchObject({ status: 'mismatch', reason: 'mines' });
  });

  test('mine REMOVE leaves out the mines of a #DEFAULT branch the play left, but none from before the block', async () => {
    const lines = [
      '#001D2:0A',
      ...CONDITIONAL.flatMap((line) => (line === '#DEFAULT' ? [line, '#003D4:0A0B'] : [line])),
    ];
    const { replay, document } = await recordMissing(lines, { mineModifier: 'REMOVE' });
    expect(replay.chart.conditionalBlocks?.[0]?.branch).toBe(0);
    const unchecked = { status: 'unchecked', reason: 'conditional' };
    expect(replay.play.mines).toEqual({ modifier: 'REMOVE', removed: 1 });
    expect(verifyReplayChart(replay, document)).toEqual(unchecked);
    replay.play.mines = { modifier: 'REMOVE', removed: 3 };
    expect(verifyReplayChart(replay, document)).toEqual(unchecked);
    replay.play.mines = { modifier: 'REMOVE', removed: 0 };
    expect(verifyReplayChart(replay, document)).toMatchObject({ status: 'mismatch', reason: 'mines' });
  });

  test('EXTRA NOTE adds no note to the #DEFAULT branches in play that the document lacks', async () => {
    const lines = CONDITIONAL.flatMap((line) => (line === '#DEFAULT' ? [line, '#00301:0B0B'] : [line]));
    const { replay, document } = await recordMissing(['#WAV0B b.wav', ...lines], { extraNoteDepth: 1 });
    expect(replay.play.extraNotes).toEqual({ depth: 1, scratch: false, changed: false });
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'unchecked', reason: 'conditional' });
    // Replays from before told that it changed the chart: they are of another chart, which is not compared.
    replay.play.extraNotes!.changed = true;
    expect(verifyReplayChart(replay, document).status).toBe('unchecked');
    replay.play.extraNotes!.changed = false;
    const [note] = replay.chart.notes;
    replay.chart.notes.unshift({ ...note!, timeUs: note!.timeUs - 1_000 });
    expect(verifyReplayChart(replay, document)).toMatchObject({ status: 'mismatch', reason: 'notes' });
  });

  test('a play that kept to the #DEFAULT branches matches the play document', async () => {
    const { replay, document } = await recordMissing(CONDITIONAL.map((line) => line.replace('>=4', '>=5')));
    expect(replay.chart.conditionalBlocks?.[0]?.branch).toBe(1);
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'verified' });
  });

  test('a play of another branch is left unchecked, but for the notes of the #DEFAULT branches', async () => {
    const { replay, document } = await recordMissing(CONDITIONAL);
    expect(replay.chart.conditionalBlocks?.[0]?.branch).toBe(0);
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'unchecked', reason: 'conditional' });
    replay.chart.notes.shift();
    expect(verifyReplayChart(replay, document)).toMatchObject({ status: 'mismatch', reason: 'notes' });
  });

  test('the zones of the #DEFAULT branches are checked, whichever branch was taken', async () => {
    const lines = CONDITIONAL.flatMap((line) =>
      line === '#DEFAULT' ? ['#003SF:0100', line, '#003SF:0001', '#00316:0001'] : [line],
    );
    for (const [chartLines, status] of [
      [lines, 'unchecked'],
      [lines.map((line) => line.replace('>=4', '>=5')), 'verified'],
    ] as const) {
      const { replay, document } = await recordMissing([...chartLines]);
      expect(verifyReplayChart(replay, document)).toMatchObject({ status });
      const zone = replay.chart.notes.find((note) => note.zone === true && note.conditional?.branch === 1)!;
      zone.endTimeUs! += 200_000;
      expect(verifyReplayChart(replay, document)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    }
  });

  test('the #EXRANK changes are checked up to the branch taken', async () => {
    const lines = [
      '#EXRANK01 50',
      '#EXRANK02 150',
      '#001A0:01',
      ...CONDITIONAL.flatMap((line) =>
        line === '#00312:01' ? [line, '#003A0:02'] : line === '#DEFAULT' ? [line, '#003A0:01', '#004A0:02'] : [line],
      ),
    ];
    const { replay, document } = await recordMissing(lines);
    const { judgeRank } = replay.chart;
    expect(judgeRank.timeline?.map(({ exRankValue }) => exRankValue)).toEqual([50, 150]);
    const unchecked = { status: 'unchecked', reason: 'conditional' };
    expect(verifyReplayChart(replay, document)).toEqual(unchecked);
    const [shared, branch] = judgeRank.timeline!;
    judgeRank.timeline = [shared!];
    expect(verifyReplayChart(replay, document)).toEqual(unchecked);
    for (const timeline of [
      [branch!],
      [{ ...shared!, exRankValue: 60 }, branch!],
      [shared!, { ...branch!, timeUs: shared!.timeUs + 100_000 }],
    ]) {
      judgeRank.timeline = timeline;
      expect(verifyReplayChart(replay, document)).toMatchObject({ status: 'mismatch', reason: 'judge-rank' });
    }
    // A play that kept to the #DEFAULT branches has every change of the document.
    const kept = await recordMissing(lines.map((line) => line.replace('>=4', '>=5')));
    expect(verifyReplayChart(kept.replay, kept.document)).toEqual({ status: 'verified' });
    kept.replay.chart.judgeRank.timeline!.pop();
    expect(verifyReplayChart(kept.replay, kept.document)).toMatchObject({ status: 'mismatch', reason: 'judge-rank' });
  });

  test('a branch only the 2P player took leaves the play unchecked too', async () => {
    const { replay, document } = await recordMissing(CONDITIONAL.map((line) => line.replace('>=4', '>=5')));
    const [block] = replay.chart.conditionalBlocks!;
    block!.secondPlayer = { branch: 1 };
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'verified' });
    block!.secondPlayer = {};
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'verified' });
    block!.secondPlayer = { branch: 0 };
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'unchecked', reason: 'conditional' });
  });

  test('a made-up block that hides the missed notes does not verify', async () => {
    const { replay, document } = await recordMissing(['#WAV01 a.wav', '#00111:01010101']);
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'verified' });
    replay.chart.conditionalBlocks = [{ timeUs: 0, defaultBranch: 0, branch: 1 }];
    for (const note of replay.chart.notes) note.conditional = { block: 0, branch: 0 };
    expect(simulateReplay(replay, { ruleset: 'lr2' }).judge.poor).toBe(0);
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'unchecked', reason: 'conditional' });
  });

  test('a tail played elsewhere than charted needs a branch taken before it', async () => {
    const { replay, document } = await recordMissing(['#WAV01 a.wav', '#LNTYPE 1', '#00151:01', '#00351:01']);
    const [note] = replay.chart.notes;
    note!.playedEndTimeUs = note!.endTimeUs;
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'verified' });
    note!.playedEndTimeUs = note!.timeUs + 50_000;
    const moved = { status: 'mismatch', reason: 'notes' };
    expect(verifyReplayChart(replay, document)).toMatchObject(moved);
    const block = { timeUs: note!.endTimeUs!, defaultBranch: 0 };
    replay.chart.conditionalBlocks = [block];
    expect(verifyReplayChart(replay, document)).toMatchObject(moved);
    replay.chart.conditionalBlocks = [{ ...block, branch: 1, timeUs: block.timeUs + 1 }];
    expect(verifyReplayChart(replay, document)).toMatchObject(moved);
    replay.chart.conditionalBlocks = [{ ...block, branch: 1 }];
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'unchecked', reason: 'conditional' });
  });
});
