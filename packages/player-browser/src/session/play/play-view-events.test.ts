import { describe, expect, test } from 'vite-plus/test';
import type { PlayViewEvent } from '../../view/types.ts';
import type { PlayMoment } from './play-session-theme.ts';
import { PlayViewHistory, playViewEventFromMoment } from './play-view-events.ts';

describe('playViewEventFromMoment', () => {
  test('passes the scene stages and exit phases on with their play-clock time', () => {
    for (const kind of [
      'scene-start',
      'input-start',
      'load-end',
      'play-start',
      'music-end',
      'exit-fade-out',
      'exit-close',
    ] as const) {
      expect(playViewEventFromMoment({ kind, at: 1200 })).toEqual({ kind, atMs: 1200 });
    }
  });

  test('a judge moment carries its judgment, lane, timing and combo, and is dropped for a judgment of no kind', () => {
    expect(
      playViewEventFromMoment({
        kind: 'judge',
        side: '2P',
        at: 50,
        judge: 'GREAT',
        channel: '21',
        deltaMs: -8,
        combo: 3,
      }),
    ).toEqual({ kind: 'judge', judge: 'GREAT', side: '2P', channel: '21', deltaMs: -8, combo: 3, atMs: 50 });
    expect(playViewEventFromMoment({ kind: 'judge', side: '1P', at: 50, judge: 'POOR', combo: 0 })).toEqual({
      kind: 'judge',
      judge: 'POOR',
      side: '1P',
      combo: 0,
      atMs: 50,
    });
    const emptyPoor = {
      judge: 'POOR',
      side: '2P',
      channel: '21',
      emptyPoor: true,
      emptyPoorDeltaMs: -300,
      combo: 3,
    } as const;
    expect(playViewEventFromMoment({ kind: 'judge', ...emptyPoor, at: 50 })).toEqual({
      kind: 'judge',
      ...emptyPoor,
      atMs: 50,
    });
    expect(playViewEventFromMoment({ kind: 'judge', side: '1P', at: 50, judge: 'READY', combo: 0 })).toBeUndefined();
  });

  test('passes a view setting the keys changed on with its play-clock time', () => {
    expect(playViewEventFromMoment({ kind: 'view-setting', setting: 'sudden', at: 30 })).toEqual({
      kind: 'view-setting',
      setting: 'sudden',
      atMs: 30,
    });
  });

  test('passes the full combo, gauge moves and bombs on with their play-clock time', () => {
    expect(playViewEventFromMoment({ kind: 'full-combo', at: 9 })).toEqual({ kind: 'full-combo', atMs: 9 });
    expect(playViewEventFromMoment({ kind: 'gauge', previous: 20, next: 22, at: 11 })).toEqual({
      kind: 'gauge',
      previous: 20,
      next: 22,
      atMs: 11,
    });
    expect(playViewEventFromMoment({ kind: 'bomb', channel: '13', at: 7 })).toEqual({
      kind: 'bomb',
      channel: '13',
      atMs: 7,
    });
  });

  test("maps the engine's lane commands to lane, hold, long-note and POOR-image events", () => {
    const lane = (moment: Omit<Extract<PlayMoment, { kind: 'lane-command' }>, 'at'>) =>
      playViewEventFromMoment({ ...moment, at: 6 });
    expect(lane({ kind: 'lane-command', command: { kind: 'flash-lane', channel: '11' } })).toEqual({
      kind: 'lane',
      channel: '11',
      action: 'flash',
      atMs: 6,
    });
    expect(lane({ kind: 'lane-command', command: { kind: 'press-lane', channel: '11' } })).toMatchObject({
      action: 'press',
    });
    expect(lane({ kind: 'lane-command', command: { kind: 'release-lane', channel: '11' } })).toMatchObject({
      action: 'release',
    });
    expect(lane({ kind: 'lane-command', command: { kind: 'hold-lane-until-beat', channel: '16', beat: 8 } })).toEqual({
      kind: 'lane-hold',
      channel: '16',
      untilBeat: 8,
      atMs: 6,
    });
    expect(
      lane({ kind: 'lane-command', command: { kind: 'long-note-start', channel: '12', beat: 4, mode: 'cn' } }),
    ).toEqual({ kind: 'long-note-start', channel: '12', beat: 4, mode: 'cn', atMs: 6 });
    expect(
      lane({ kind: 'lane-command', command: { kind: 'long-note-end', channel: '12', outcome: 'dropped' } }),
    ).toEqual({ kind: 'long-note-end', channel: '12', outcome: 'dropped', atMs: 6 });
    expect(
      lane({ kind: 'lane-command', command: { kind: 'hell-charge', channel: '12', beat: 4, state: 'draining' } }),
    ).toEqual({ kind: 'hell-charge', channel: '12', beat: 4, state: 'draining', atMs: 6 });
    expect(lane({ kind: 'lane-command', command: { kind: 'trigger-poor-bga', seconds: 3.5 } })).toEqual({
      kind: 'poor-bga',
      shown: true,
      seconds: 3.5,
      atMs: 6,
    });
    expect(lane({ kind: 'lane-command', command: { kind: 'clear-poor-bga' } })).toEqual({
      kind: 'poor-bga',
      shown: false,
      atMs: 6,
    });
  });
});

describe('PlayViewHistory', () => {
  const press = (atMs: number): PlayViewEvent => ({ kind: 'lane', channel: '11', action: 'press', atMs });
  const seek = (atMs: number): PlayViewEvent => ({ kind: 'seek', seconds: 4, gauge: 20, judgments: [], atMs });

  test('gives each view every event once, however often they take turns', () => {
    const history = new PlayViewHistory();
    const [first, second] = [{}, {}];
    history.add({ kind: 'scene-start', atMs: 1 });
    history.add(press(2));
    expect(history.take(first).map(({ kind }) => kind)).toEqual(['scene-start', 'lane']);
    expect(history.take(first)).toEqual([]);
    history.add(press(3));
    expect(history.take(second)).toEqual([{ kind: 'scene-start', atMs: 1 }, press(2), press(3)]);
    history.add(press(4));
    expect(history.take(first)).toEqual([press(3), press(4)]);
    expect(history.take(second)).toEqual([press(4)]);
  });

  test('a seek leaves the stages of the scene alone of what came before', () => {
    const history = new PlayViewHistory();
    const view = {};
    history.add({ kind: 'scene-start', atMs: 1 });
    history.add({ kind: 'play-start', atMs: 2 });
    history.add({ kind: 'judge', judge: 'GREAT', side: '1P', atMs: 3 });
    history.take(view);
    history.add(press(4));
    history.add(seek(5));
    history.add(press(6));
    // The view that has the stages does not get them again.
    expect(history.take(view)).toEqual([seek(5), press(6)]);
    history.add(seek(7));
    expect(history.take({}).map(({ atMs }) => atMs)).toEqual([1, 2, 7]);
    expect(history.take(view)).toEqual([seek(7)]);
  });
});
