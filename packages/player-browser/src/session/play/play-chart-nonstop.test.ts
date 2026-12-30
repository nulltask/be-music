import { parseBMS, parseChart } from '@be-music/chart-parser';
import type { BeMusicJSON } from '@be-music/chart-source';
import {
  applyCourseLongNoteConstraint,
  applyUndefinedLongNoteMode,
  prepareNonstopCourse,
  type CourseConstraint,
} from '@be-music/player-engine/course';
import { autoPlay } from '@be-music/player-engine';
import { parseReplay, serializeReplay, type BeMusicReplay } from '@be-music/player-engine/replay';
import type { LibraryChart } from '@be-music/player-scene-model';
import { describe, expect, test } from 'vite-plus/test';
import { prepareChart } from './play-chart.ts';
import type { PlaySessionOptions } from './play-options.ts';
import { PlaySession } from './play-session.ts';

/** A BMS stage of a tap and two long notes, `lines` naming their mode. */
const bms = (...lines: string[]): BeMusicJSON =>
  parseBMS(
    ['#PLAYER 1', '#BPM 150', '#WAV01 a.wav', '#LNTYPE 1', ...lines, '#00111:01', '#00251:0100010001000100'].join('\n'),
  );
/** A bmson stage of three long notes: one that names no mode, an LN and a CN. */
const bmson = parseChart(
  JSON.stringify({
    version: '1.0.0',
    info: { init_bpm: 150, resolution: 240, mode_hint: 'beat-7k' },
    sound_channels: [
      {
        name: 'a.wav',
        notes: [
          { x: 1, y: 960, l: 240 },
          { x: 2, y: 960, l: 240, t: 1 },
          { x: 3, y: 960, l: 240, t: 2 },
        ],
      },
    ],
  }),
  'bmson',
);

const entryOf = (chart: BeMusicJSON): LibraryChart => ({
  id: 'chart',
  sourceId: 'source',
  sourceKind: 'directory',
  sourceLabel: 'Source',
  chartPath: 'song/chart.bms',
  directoryLabel: 'song',
  fileLabel: 'chart.bms',
  title: 'Chart',
  totalNotes: 0,
  chart,
});

/** The mode the player plays each long note of `chart` in, by time and lane, under an LN MODE or as in a replay. */
function playedModes(
  chart: BeMusicJSON,
  longNoteMode: 'LN' | 'CN' | 'HCN',
  replay?: PlaySessionOptions['replay'],
): (number | undefined)[] {
  const play = new PlaySession({ longNoteMode, ...(replay !== undefined ? { replay } : {}) });
  prepareChart(play, entryOf(chart));
  return play
    .preparedChart!.notes.filter((note) => note.endSeconds !== undefined)
    .map((note) => note.longNoteMode ?? play.preparedChart!.resolvedChart.lnMode);
}

describe('LN MODE in a NONSTOP course', () => {
  test.each<[string, BeMusicJSON[], CourseConstraint[]]>([
    ['stages that name none', [bms(), bms()], []],
    ['stages that name LN', [bms('#LNMODE 1'), bms('#LNMODE 1')], []],
    ['a stage that names LN before one that names none', [bms('#LNMODE 1'), bms()], []],
    ['a stage that names LN after one that names none', [bms(), bms('#LNMODE 1')], []],
    ['a stage that names CN before one that names none', [bms('#LNMODE 2'), bms()], []],
    ['stages that name CN and LN', [bms('#LNMODE 2'), bms('#LNMODE 1')], []],
    ['stages of the LONGMODE option', [bms('#OPTION charatbeatHDX:LONGMODE 1'), bms()], []],
    ['a course that asks for LN', [bms(), bms()], ['ln']],
    ['a course that asks for CN of a stage that names LN', [bms(), bms('#LNMODE 1')], ['cn']],
    ['a bmson stage', [bmson, bms(), bms('#LNMODE 1')], []],
  ])('plays each stage of %s as the stage alone', (_name, stages, constraints) => {
    for (const longNoteMode of ['LN', 'CN', 'HCN'] as const) {
      const prepared = prepareNonstopCourse(
        stages.map((chart) => ({ chart })),
        { constraints, connections: stages.slice(1).map(() => 'blank2' as const) },
      );
      if (!prepared.ok) throw new Error(prepared.reason);
      const alone = stages.flatMap((chart) =>
        playedModes(applyCourseLongNoteConstraint(chart, constraints), longNoteMode),
      );
      expect(playedModes(prepared.course.chart, longNoteMode), longNoteMode).toEqual(alone);
    }
  });
});

test('shows the BPM range of the stages, and scrolls at the 150 BPM of the stitched chart', () => {
  const stage = (bpm: number) => parseBMS(`#PLAYER 1\n#BPM ${bpm}\n#WAV01 a.wav\n#00111:01010101\n#00211:01010101`);
  const prepared = prepareNonstopCourse(
    [180, 200, 174].map((bpm) => ({ chart: stage(bpm) })),
    { constraints: [], connections: ['blank2', 'blank2'] },
  );
  if (!prepared.ok) throw new Error(prepared.reason);
  const { chart, map } = prepared.course;
  const play = new PlaySession({ nonstop: map });
  prepareChart(play, entryOf(chart));
  expect(play.chartBPMRange).toEqual({ minBPM: 150, maxBPM: 150, mainBPM: 150 });
  expect(play.shownBPMRange).toEqual({ minBPM: 174, maxBPM: 200 });
  expect(play.displayBPM(0)).toBe(180);
});

describe('the replay of a NONSTOP course', () => {
  const stitch = (...stages: BeMusicJSON[]): BeMusicJSON => {
    const prepared = prepareNonstopCourse(
      stages.map((chart) => ({ chart })),
      { constraints: [], connections: stages.slice(1).map(() => 'blank2' as const) },
    );
    if (!prepared.ok) throw new Error(prepared.reason);
    return prepared.course.chart;
  };
  /** The replay of a play of `chart`, with the modes its notes were played in. */
  async function record(chart: BeMusicJSON): Promise<{ replay: BeMusicReplay; modes: (number | undefined)[] }> {
    let recorded: BeMusicReplay | undefined;
    await autoPlay(chart, {
      writeOutput: () => undefined,
      speed: 16,
      leadInMs: 0,
      audio: false,
      tui: false,
      recordReplay: {},
      onReplayRecorded: (replay) => void (recorded = replay),
    });
    const replay = parseReplay(serializeReplay(recorded!));
    return { replay, modes: replay.chart.notes.filter(({ type }) => type === 'long').map(({ lnMode }) => lnMode) };
  }

  test.each<[string, BeMusicJSON]>([
    ['stages that name LN and none', stitch(bms('#LNMODE 1'), bms())],
    ['stages that name CN and none', stitch(bms('#LNMODE 2'), bms())],
    ['a bmson stage', stitch(bmson, bms())],
  ])('plays back %s in the recorded modes, whatever LN MODE says', async (_name, chart) => {
    for (const lnMode of [1, 2, 3] as const) {
      const { replay, modes } = await record(applyUndefinedLongNoteMode(chart, lnMode));
      expect(playedModes(chart, 'LN', replay)).toEqual(modes);
      expect(playedModes(chart, 'CN', replay)).toEqual(modes);
    }
  });

  // The stitched chart named no mode then, so LN MODE changed the notes of the first stage too (ADR 0063).
  test('opens when it was recorded with LN MODE on every note, in the modes the stages name', async () => {
    const chart = stitch(bms('#LNMODE 1'), bms());
    const unnamed = {
      ...chart,
      metadata: { ...chart.metadata, lnMode: 2 },
      events: chart.events.map(({ prepared: _prepared, ...event }) => event),
    };
    const { replay, modes } = await record(unnamed);
    expect(modes).toEqual([2, 2, 2, 2]);
    expect(playedModes(chart, 'LN', replay)).toEqual([1, 1, 2, 2]);
  });
});
