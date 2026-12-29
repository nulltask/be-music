import { parseBMS, parseChart } from '@be-music/chart-parser';
import type { BeMusicJSON } from '@be-music/chart-source';
import {
  applyCourseLongNoteConstraint,
  prepareNonstopCourse,
  type CourseConstraint,
} from '@be-music/player-engine/course';
import type { LibraryChart } from '@be-music/player-scene-model';
import { describe, expect, test } from 'vite-plus/test';
import { prepareChart } from './play-chart.ts';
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

/** The mode the player plays each long note of `chart` in, by time and lane, under an LN MODE. */
function playedModes(chart: BeMusicJSON, longNoteMode: 'LN' | 'CN' | 'HCN'): (number | undefined)[] {
  const play = new PlaySession({ longNoteMode });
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
