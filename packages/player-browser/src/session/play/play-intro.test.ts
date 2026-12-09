import { describe, expect, test } from 'vite-plus/test';
import { FALLBACK_INTRO_DELAY_MS } from '../../stage/design.ts';
import { playIntroMs } from './play-intro.ts';

describe('playIntroMs', () => {
  test('follows the theme: PLAY START, the READY interval after load end, or the fallback wait', () => {
    expect(
      playIntroMs({ loadEndOffsetMs: 500, playStartOffsetMs: 2000, playStartAfterLoadEndMs: undefined }, false),
    ).toBe(2000);
    expect(playIntroMs({ loadEndOffsetMs: 500, playStartOffsetMs: 2000, playStartAfterLoadEndMs: 1000 }, false)).toBe(
      1500,
    );
    expect(playIntroMs({ loadEndOffsetMs: 0, playStartOffsetMs: 0, playStartAfterLoadEndMs: undefined }, false)).toBe(
      FALLBACK_INTRO_DELAY_MS,
    );
  });

  test('is nothing for a play that skips its intro', () => {
    expect(playIntroMs({ loadEndOffsetMs: 500, playStartOffsetMs: 2000, playStartAfterLoadEndMs: 1000 }, true)).toBe(0);
    expect(playIntroMs({ loadEndOffsetMs: 0, playStartOffsetMs: 0, playStartAfterLoadEndMs: undefined }, true)).toBe(0);
  });
});
