import { listNotesInPlay, type NoteInPlay } from '@be-music/player-engine/display';
import { expect, test } from 'vite-plus/test';
import { GoneDrawObjects } from '../../../chart/note-draw-window.ts';
import type { PlayfieldContext } from './context.ts';
import { renderNotes } from './notes.ts';

const LANE = { x: 10, w: 20, top: 0, bottom: 400 };

/** The invisible notes a frame at the start of a one-lane play draws, by height above the judgment line. */
function drawnInvisibleNotes(invisibleNotes: readonly NoteInPlay[]): number[] {
  const drawn: number[] = [];
  const nothing = (): undefined => undefined;
  const context = {
    play: {
      resolvedChart: undefined,
      laneChannels: ['11'],
      chartPlayVariant: '7',
      laneX: new Map([['11', LANE]]),
      notes: [],
      drawNotes: [],
      mineNotes: [],
      invisibleNotes,
      isIntroPlaying: () => false,
      playClock: () => 0,
      maxLongNoteBeatSpan: 0,
      currentBeat: () => 0,
      scrollHiSpeed: { valueAt: () => 1 },
      isAutoplayedChannel: () => false,
      beatAtSeconds: (seconds: number) => seconds,
      noteDrawRules: 'lr2',
    },
    options: {},
    playFrame: {
      state: { view: { hiSpeed: { locked: false } } },
      playOptions: {},
      viewPreferences: { showInvisibleNotes: true, bpmGuideKinds: undefined },
    },
    noteOverscan: 0,
    noteLayer: { position: { set: nothing } },
    noteLayerPool: { begin: nothing, end: nothing },
    goneDrawObjects: new GoneDrawObjects(),
    measureBeatCache: { chartId: undefined, beats: [] },
    playfieldSkin: {
      pixelsPerBeat: 100,
      stage: { width: 1280, height: 720 },
      noteCell: nothing,
      measureLines: nothing,
    },
    skinBinding: {
      drawsInvisibleNotes: true,
      addInvisibleNote: (note: { y: number }) => drawn.push(LANE.bottom - note.y),
    },
  };
  renderNotes(context as unknown as PlayfieldContext, 0, 400);
  return drawn;
}

test('draws the invisible notes in play, not those of a #CONDITIONAL branch that is not taken', () => {
  const event = { measure: 0, position: [0, 1], channel: '31', value: '01' } as const;
  const note = (beat: number) => ({ channel: '11', beat, seconds: beat, judged: true, event });
  const { invisibleNotes } = listNotesInPlay({
    scorableNotes: [],
    notes: [],
    renderNotes: [],
    renderLandmineNotes: [],
    renderInvisibleNotes: [note(1), { ...note(2), conditionalHidden: true }, note(3)],
  });
  expect(drawnInvisibleNotes(invisibleNotes)).toEqual([100, 300]);
});
