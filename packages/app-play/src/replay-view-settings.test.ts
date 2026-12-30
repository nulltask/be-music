import { describe, expect, it } from 'vite-plus/test';
import { parseStoredReplayView } from './replay-view-settings.ts';

const ALL_ON = { tempo: true, hiSpeed: true, covers: true, lift: true };

describe('parseStoredReplayView', () => {
  it('turns everything on when nothing readable is stored', () => {
    expect(parseStoredReplayView(null)).toEqual(ALL_ON);
    expect(parseStoredReplayView('not json')).toEqual(ALL_ON);
    expect(parseStoredReplayView('[]')).toEqual(ALL_ON);
  });

  it('reads each toggle on its own and ignores anything that is not a boolean', () => {
    expect(parseStoredReplayView(JSON.stringify({ tempo: false, hiSpeed: 'no', covers: false, extra: 1 }))).toEqual({
      tempo: false,
      hiSpeed: true,
      covers: false,
      lift: true,
    });
  });
});
