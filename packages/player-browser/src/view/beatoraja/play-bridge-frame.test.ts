import { parseChart } from '@be-music/chart-parser';
import type { LibraryChart } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { beatorajaPlayBridgeStart, type BeatorajaPlayBridgeSource } from './play-bridge-frame.ts';

const json = parseChart('#BPM 120\n#00111:01', 'bms');
const chart = { id: 'a', title: 'a', chartPath: 'a.bms', chart: json, bpm: 120, totalNotes: 1 } as LibraryChart;

describe('beatorajaPlayBridgeStart', () => {
  it('tells bmz-player’s session mode from how the play was started', () => {
    const modeOf = (options: BeatorajaPlayBridgeSource['options'], autoPlay = false) => {
      const play = { chart, chartPlayVariant: '7', options } as unknown as BeatorajaPlayBridgeSource;
      return beatorajaPlayBridgeStart(play, autoPlay).bmz?.facts?.sessionMode;
    };
    const replay = { play: {} };
    expect(modeOf({})).toBe(0);
    expect(modeOf({ battleMode: 'TWO-PLAYER' })).toBe(0);
    expect(modeOf({ practiceRange: {} })).toBe(1);
    expect(modeOf({}, true)).toBe(2);
    // One player playing both sides is no battle.
    expect(modeOf({ battleMode: 'BATTLE' }, true)).toBe(2);
    expect(modeOf({ battleMode: 'TWO-PLAYER' }, true)).toBe(3);
    expect(modeOf({ replay }, true)).toBe(0);
    expect(modeOf({ course: {}, battleMode: 'TWO-PLAYER' }, true)).toBe(2);
    expect(modeOf({ nonstop: {} }, true)).toBe(2);
  });
});
