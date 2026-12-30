import { describe, expect, test } from 'vite-plus/test';
import { resolveChart } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser/core';
import type { TimedPlayableNote } from '../playable-notes.ts';
import { preparePlaybackChart } from './bootstrap.ts';
import { command, observePlay, tap } from './characterization/harness.ts';
import { isNoteInPlay, listNotesInPlay, type NotesInPlay } from './notes-in-play.ts';
import { resolvePlayChart } from './play-chart.ts';

type PrepareOptions = NonNullable<Parameters<typeof preparePlaybackChart>[1]>;

/** Notes on key 1, with a block at measure 2 that brings key 2 in, and the mine and the invisible object beside it. */
const LINES = [
  '#BPM 240',
  '#WAV01 a.wav',
  '#00111:01',
  '#CONDITIONAL 2',
  '#WHEN COMBO>=1',
  '#00212:01',
  '#002D4:01',
  '#00235:01',
  '#DEFAULT',
  '#00211:01',
  '#002D6:01',
  '#00237:01',
  '#ENDCONDITIONAL',
  '#00311:01',
];

function prepare(lines: readonly string[] = LINES, options: PrepareOptions = {}) {
  const { chart, conditionalChart } = resolvePlayChart(parseBMS(lines.join('\n')), { conditionalBranches: true });
  return {
    chart,
    conditionalChart,
    prepared: preparePlaybackChart(resolveChart(chart), { conditionalChart, ...options }, 0, () => 0.5),
  };
}

const places = (notes: ReadonlyArray<{ readonly channel: string; readonly beat: number }>) =>
  notes.map((note) => `${note.channel}@${note.beat}`);
const placesOf = ({ notes, drawNotes, mineNotes, invisibleNotes }: NotesInPlay) => ({
  notes: places(notes),
  drawNotes: places(drawNotes),
  mineNotes: places(mineNotes),
  invisibleNotes: places(invisibleNotes),
});

const DEFAULT_PATH = {
  notes: ['11@4', '11@8', '11@12'],
  drawNotes: ['11@4', '11@8', '11@12'],
  mineNotes: ['16@8'],
  invisibleNotes: ['17@8'],
};
const WHEN_PATH = {
  notes: ['11@4', '12@8', '11@12'],
  drawNotes: ['11@4', '12@8', '11@12'],
  mineNotes: ['14@8'],
  invisibleNotes: ['15@8'],
};

describe('listNotesInPlay', () => {
  test('gives a prepared chart the notes its play starts with, though it holds those of every branch', () => {
    const { prepared } = prepare();
    expect(prepared.notes).toHaveLength(4);
    expect(placesOf(listNotesInPlay(prepared))).toEqual(DEFAULT_PATH);
  });

  test('gives the note objects of the chart, in arrays of its own', () => {
    const { prepared } = prepare();
    const { notes, drawNotes, mineNotes } = listNotesInPlay(prepared);
    expect(notes.every((note) => (prepared.notes as readonly unknown[]).includes(note))).toBe(true);
    // A caller that empties its list leaves the chart alone.
    mineNotes.length = 0;
    expect(prepared.renderLandmineNotes).toHaveLength(2);
    // The notes and the drawn notes are one array where they hold the same, so nobody walks them twice.
    expect(drawNotes).toBe(notes);
  });

  test('sorts the notes by time and the drawn ones by beat', () => {
    // A note a branch moved: `seconds` follows its clock, while the array keeps the place it was prepared at.
    const note = (beat: number, seconds: number, hidden?: true): TimedPlayableNote => ({
      channel: '11',
      beat,
      seconds,
      judged: false,
      event: { measure: 0, position: [0, 1], channel: '11', value: '01' },
      ...(hidden ? { conditionalHidden: true } : {}),
    });
    const notes = [note(4, 3), note(2, 1), note(3, 2, true)];
    const next = note(9, 0.5);
    const listed = listNotesInPlay({
      scorableNotes: notes,
      notes,
      renderNotes: [next, ...notes],
      renderLandmineNotes: [],
      renderInvisibleNotes: [notes[0]!, notes[1]!],
    });
    expect(places(listed.notes)).toEqual(['11@2', '11@4']);
    expect(places(listed.drawNotes)).toEqual(['11@2', '11@4', '11@9']);
    expect(places(listed.invisibleNotes)).toEqual(['11@2', '11@4']);
  });

  test('leaves the branches a play does not start on out of a PRACTICE loop’s next round', () => {
    const practice = { startMs: 0, endMs: 4000, loop: true };
    const { prepared } = prepare(LINES, { practice } as PrepareOptions);
    const { drawNotes } = listNotesInPlay(prepared);
    expect(drawNotes.some((note) => note.channel === '12')).toBe(false);
  });

  test('gives both players of a two-player play the notes they start with', () => {
    const { prepared } = prepare(LINES, { battleMode: 'TWO-PLAYER', judgeRuleset: 'lr2' });
    expect(placesOf(listNotesInPlay(prepared)).notes.sort()).toEqual(
      ['11@4', '11@8', '11@12', '21@4', '21@8', '21@12'].sort(),
    );
  });
});

test('a chart without blocks plays all its notes', () => {
  const { prepared } = prepare(LINES.filter((line) => !/CONDITIONAL|WHEN|DEFAULT/u.test(line)));
  expect(prepared.notes.every((note) => isNoteInPlay(note))).toBe(true);
  expect(listNotesInPlay(prepared).notes).toHaveLength(prepared.notes.length);
});

describe('the frames of a play', () => {
  /** Each set of notes, mines and invisible objects the frames of a play show, in turn. */
  async function shown(script: Parameters<typeof observePlay>[0]['script'], lines?: readonly string[]) {
    const { chart, conditionalChart } = prepare(lines);
    const seen: Array<ReturnType<typeof placesOf>> = [];
    await observePlay({
      driver: 'manual',
      chart,
      script,
      options: { conditionalChart, judgeRuleset: 'lr2' },
      onFrame: ({ notes, landmineNotes = [], invisibleNotes = [] }) => {
        const inPlay = {
          notes: places(notes),
          drawNotes: places(notes),
          mineNotes: places(landmineNotes),
          invisibleNotes: places(invisibleNotes),
        };
        if (JSON.stringify(inPlay) !== JSON.stringify(seen.at(-1))) seen.push(inPlay);
      },
    });
    return seen;
  }

  test('show the notes of the branch a block takes in place of the default’s', async () => {
    expect(await shown(tap(1000, '11'))).toEqual([DEFAULT_PATH, WHEN_PATH]);
    expect(await shown([])).toEqual([DEFAULT_PATH]);
  });

  test('show the judged FREE ZONE of the branch a block takes', async () => {
    const lines = [
      '#BPM 240',
      '#WAV01 a.wav',
      '#00111:01',
      '#CONDITIONAL 2',
      '#WHEN COMBO>=1',
      '#002SG:0101',
      '#DEFAULT',
      '#002SG:00010001',
      '#ENDCONDITIONAL',
    ];
    const notes = (await shown(tap(1000, '11'), lines)).map(({ drawNotes }) => drawNotes);
    expect(notes).toEqual([
      ['11@4', '17@9'],
      ['11@4', '17@8'],
    ]);
  });

  test.each([
    ['17', 'the first side', '11'],
    ['27', 'the second side', '21'],
  ])('show the FREE ZONE of the branch a block takes: %s, %s', async (zone, _, key) => {
    const lines = [
      '#PLAYER 3',
      '#BPM 240',
      '#WAV01 a.wav',
      '#00116:01',
      '#00126:01',
      `#001${key}:01`,
      '#CONDITIONAL 2',
      // The scratches at measure 1, which make a FREE ZONE of the objects beside them, are missed.
      '#WHEN MAXCOMBO>=1',
      `#002${zone}:01`,
      '#DEFAULT',
      `#002${zone}:0001`,
      '#ENDCONDITIONAL',
      `#003${zone}:01`,
    ];
    const zones = async (script: Parameters<typeof shown>[0]) =>
      (await shown(script, lines)).map(({ drawNotes }) => drawNotes.filter((note) => note.startsWith(zone)));
    const [onDefault, onWhen] = [
      [`${zone}@10`, `${zone}@12`],
      [`${zone}@8`, `${zone}@12`],
    ];
    expect(await zones(tap(1000, key))).toEqual([onDefault, onWhen]);
    expect(await zones([])).toEqual([onDefault]);
    const back = command(2500, { kind: 'seek', seconds: 0 });
    expect(await zones([...tap(1000, key), back])).toEqual([onDefault, onWhen, onDefault]);
  });

  test('show the default branch again once a seek goes back before the block', async () => {
    const script = [...tap(1000, '11'), command(2500, { kind: 'seek', seconds: 0 })];
    expect(await shown(script)).toEqual([DEFAULT_PATH, WHEN_PATH, DEFAULT_PATH]);
  });
});
