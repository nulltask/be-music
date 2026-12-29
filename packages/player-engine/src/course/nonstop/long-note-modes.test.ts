import { computePlayFingerprint, resolveChart } from '@be-music/chart-model';
import { parseBMS, parseChart, parseLRX } from '@be-music/chart-parser';
import type { BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import type { CourseConstraint, NonstopConnection } from '../definition.ts';
import { applyUndefinedLongNoteMode } from '../long-note.ts';
import { isOpenLongNote, leavesLongNoteModeOpen } from './long-note-modes.ts';
import { prepareNonstopCourse } from './pipeline.ts';

const bms = (...lines: string[]): BeMusicJSON => parseBMS(['#BPM 150', '#WAV01 a.wav', ...lines].join('\n'));
/** A stage of one long note, `lines` naming its mode. */
const stage = (...lines: string[]): BeMusicJSON => bms('#LNTYPE 1', ...lines, '#00111:01', '#00251:0101');
const bmson = (lnType: number | undefined, ...types: (number | undefined)[]): BeMusicJSON =>
  parseChart(
    JSON.stringify({
      version: '1.0.0',
      info: { init_bpm: 150, resolution: 240, mode_hint: 'beat-7k', ln_type: lnType },
      sound_channels: [{ name: 'a.wav', notes: types.map((t, index) => ({ x: index + 1, y: 960, l: 240, t })) }],
    }),
    'bmson',
  );

function stitch(
  stages: readonly BeMusicJSON[],
  constraints: CourseConstraint[] = [],
  connection: NonstopConnection = 'blank2',
): BeMusicJSON {
  const prepared = prepareNonstopCourse(
    stages.map((chart) => ({ chart })),
    { constraints, connections: stages.slice(1).map(() => connection) },
  );
  if (!prepared.ok) throw new Error(prepared.reason);
  return prepared.course.chart;
}

/** The modes of the long notes of `chart` under LN MODE `mode`. */
const modes = (chart: BeMusicJSON, mode: 1 | 2 | 3) =>
  resolveChart(applyUndefinedLongNoteMode(chart, mode))
    .notes.filter(({ kind }) => kind === 'ln')
    .map(({ lnMode }) => lnMode);

describe('the long notes of a stitched chart', () => {
  test.each<[string, BeMusicJSON[], CourseConstraint[], BeMusicJSON['sourceFormat'], number | undefined, number[][]]>([
    // The stages, the constraint, the format and own mode of the stitched chart, and the notes under LN, CN and HCN.
    ['no mode', [stage(), stage()], [], 'bms', undefined, [[1, 1], [2, 2], [3, 3]]], // prettier-ignore
    ['LN', [stage('#LNMODE 1'), stage('#LNMODE 1')], [], 'bms', 1, [[1, 1], [1, 1], [1, 1]]], // prettier-ignore
    ['LN, then none', [stage('#LNMODE 1'), stage()], [], 'bms', undefined, [[1, 1], [1, 2], [1, 3]]], // prettier-ignore
    ['none, then LN', [stage(), stage('#LNMODE 1')], [], 'bms', undefined, [[1, 1], [2, 1], [3, 1]]], // prettier-ignore
    ['CN, then none', [stage('#LNMODE 2'), stage()], [], 'bmson', undefined, [[2, 1], [2, 2], [2, 3]]], // prettier-ignore
    ['CN, then LN', [stage('#LNMODE 2'), stage('#LNMODE 1')], [], 'bmson', undefined, [[2, 1], [2, 1], [2, 1]]], // prettier-ignore
    ['an end object that names CN, and one that names none', [bms('#LNOBJ ZZ', '#CNOBJ YY', '#00111:01ZZ', '#00212:01YY')], [], 'bmson', undefined, [[1, 2], [2, 2], [3, 2]]], // prettier-ignore
    ['no mode in a course of LN', [stage(), stage()], ['ln'], 'bms', 1, [[1, 1], [1, 1], [1, 1]]], // prettier-ignore
    ['LN and none in a course of CN', [stage('#LNMODE 1'), stage()], ['cn'], 'bmson', undefined, [[1, 2], [1, 2], [1, 2]]], // prettier-ignore
    ['bmson notes that name none, LN and HCN', [bmson(undefined, undefined, 1, 3)], [], 'bmson', undefined, [[1, 1, 3], [2, 1, 3], [3, 1, 3]]], // prettier-ignore
    ['bmson notes under an ln_type', [bmson(1, undefined, 2)], [], 'bmson', undefined, [[1, 2], [1, 2], [1, 2]]], // prettier-ignore
  ])('of stages that name %s', (_name, stages, constraints, sourceFormat, lnMode, expected) => {
    const chart = stitch(stages, constraints);
    expect(chart.sourceFormat).toBe(sourceFormat);
    expect(chart.metadata.lnMode).toBe(lnMode);
    expect(([1, 2, 3] as const).map((mode) => modes(chart, mode))).toEqual(expected);
  });

  test('dummy long notes take the mode of their stage too', () => {
    const dummy = (...lines: string[]) => bms(...lines, '#00111:01', '#002J2:0101');
    const modesOf = (...stages: BeMusicJSON[]) =>
      resolveChart(applyUndefinedLongNoteMode(stitch(stages), 3)).dummyNotes.map(({ kind, lnMode }) => [kind, lnMode]);
    expect(modesOf(dummy('#LNMODE 1'), dummy())).toEqual([
      ['ln', 1],
      ['ln', 3],
    ]);
    expect(modesOf(dummy('#LNMODE 1'), dummy('#LNMODE 2'))).toEqual([
      ['ln', 1],
      ['ln', 2],
    ]);
  });

  test('a long note the seam turns into background sound decides nothing', () => {
    // The second stage's long note starts before the first stage's last note.
    const first = bms('#LNTYPE 1', '#LNMODE 1', '#00151:0101', '#00211:0001');
    const second = bms('#LNTYPE 1', '#00052:0101', '#00311:01');
    const chart = stitch([first, second], [], 'cut');
    const longNotes = resolveChart(chart).notes.filter(({ kind }) => kind === 'ln');
    expect(longNotes).toHaveLength(1);
    expect(chart.metadata.lnMode).toBe(1);
    expect(chart.events.some(({ prepared }) => prepared !== undefined)).toBe(false);
  });

  test('the sounds of one bmson long note name one mode', () => {
    const layered = parseChart(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 150, resolution: 240, mode_hint: 'beat-7k' },
        sound_channels: [undefined, 2].map((t, index) => ({
          name: `${index}.wav`,
          notes: [{ x: 1, y: 960, l: 240, t }],
        })),
      }),
      'bmson',
    );
    expect(modes(layered, 3)).toEqual([3]);
    expect(modes(stitch([layered]), 3)).toEqual([3]);
  });

  test('the play fingerprint does not tell a stage that names LN from one that names none', () => {
    const fingerprints = [
      [stage(), stage()],
      [stage('#LNMODE 1'), stage()],
      [stage('#LNMODE 1'), stage('#LNMODE 1')],
    ].map((stages) => computePlayFingerprint(stitch(stages), { chartPath: undefined }));
    expect(new Set(fingerprints).size).toBe(1);
  });
});

test('LN MODE decides the long notes of a chart, or of a note, that names no mode', () => {
  const open = (chart: BeMusicJSON) =>
    resolveChart(chart)
      .notes.filter(({ kind }) => kind === 'ln')
      .map((note) => isOpenLongNote(chart, note));
  expect(open(stage())).toEqual([true]);
  expect(open(stage('#LNMODE 1'))).toEqual([false]);
  expect(open(stage('#OPTION charatbeatHDX:LONGMODE 0'))).toEqual([false]);
  expect(open(bms('#LNOBJ ZZ', '#HCNOBJ YY', '#00111:01ZZ', '#00212:01YY'))).toEqual([true, false]);
  expect(open(bmson(undefined, undefined, 1, 2))).toEqual([true, false, false]);
  expect(open(bmson(1, undefined))).toEqual([false]);
  const lrx = parseLRX({ lrs: '<LRS><n c="300" s="0" /><n c="1" s="480" e="960" p="0" /></LRS>' });
  expect(leavesLongNoteModeOpen(lrx)).toBe(true);
  expect(open(lrx)).toEqual([false]);
});
