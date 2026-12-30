import type { BeMusicLongNote } from '@be-music/player-skin-sdk';
import { expect, test } from 'vite-plus/test';
import { GoneDrawObjects } from '../../../chart/note-draw-window.ts';
import type { PlayfieldContext } from './context.ts';
import { renderNotes } from './notes.ts';

const LANE = { x: 10, w: 20, top: 0, bottom: 400 };

/** The long notes a Be-Music Skin is given at the start of a one-lane play at one beat per second, 100 px a beat. */
function drawnLongNotes(
  longNotes: readonly { beat: number; endBeat: number }[],
  visualConstant: boolean,
  noteDurationMs = 2000,
) {
  const drawn: Pick<BeMusicLongNote, 'top' | 'bottom' | 'judgedTail' | 'releaseTail'>[] = [];
  const nothing = (): undefined => undefined;
  const context = {
    play: {
      resolvedChart: undefined,
      laneChannels: ['11'],
      chartPlayVariant: '7',
      laneX: new Map([['11', LANE]]),
      notes: [],
      drawNotes: longNotes.map(({ beat, endBeat }) => ({
        channel: '11',
        beat,
        seconds: beat,
        endBeat,
        endSeconds: endBeat,
        judged: false,
      })),
      mineNotes: [],
      invisibleNotes: [],
      playState: { view: { hiSpeed: { locked: false } } },
      longNotes: { stateOf: nothing, holdStateOf: nothing },
      isIntroPlaying: () => false,
      playClock: () => 0,
      maxLongNoteBeatSpan: 4,
      currentBeat: (seconds: number) => seconds,
      scrollHiSpeed: { valueAt: () => 1 },
      isAutoplayedChannel: () => false,
      resolveLongNoteLook: () => ({ family: 'cn' }),
      resolveLongNoteMode: () => 2,
      resolveJudgeRuleset: () => 'beatoraja',
      noteDrawRules: 'lr2',
    },
    options: {},
    playFrame: {
      playOptions: { visualConstant, constantFadeMs: 0, noteDurationMs },
      viewPreferences: { showInvisibleNotes: false, bpmGuideKinds: undefined },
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
      addLongNote: ({ top, bottom, judgedTail, releaseTail }: BeMusicLongNote) =>
        drawn.push({
          top,
          bottom,
          ...(judgedTail !== undefined ? { judgedTail } : {}),
          ...(releaseTail !== undefined ? { releaseTail } : {}),
        }),
    },
  };
  renderNotes(context as unknown as PlayfieldContext, 0, 400);
  return drawn;
}

test('Visual CONSTANT cuts a long note at the note duration, where nothing is judged', () => {
  const inside = { beat: 0.5, endBeat: 1.5 };
  const across = { beat: 1, endBeat: 3 };
  const past = { beat: 2.5, endBeat: 3 };
  expect(drawnLongNotes([inside, across, past], true)).toEqual([
    { top: 250, bottom: 350, releaseTail: true },
    { top: 200, bottom: 300, judgedTail: false },
  ]);
  expect(drawnLongNotes([inside, across, past], false)).toEqual([
    { top: 250, bottom: 350, releaseTail: true },
    { top: 100, bottom: 300, releaseTail: true },
    { top: 100, bottom: 150, releaseTail: true },
  ]);
});

test('Visual CONSTANT cuts at the note duration of the frame, which the player can change during the play', () => {
  const across = { beat: 1, endBeat: 3 };
  expect(drawnLongNotes([across], true, 2500)).toEqual([{ top: 150, bottom: 300, judgedTail: false }]);
  expect(drawnLongNotes([across], true, 500)).toEqual([]);
});
