import { describe, expect, it } from 'vite-plus/test';
import { resolveResultJingles } from '@be-music/player-scene-model';
import { resolveResultSoundSet } from './result-jingles.ts';

const bytes = (tag: number): Uint8Array => new Uint8Array([tag]);
const lr2 = { clear: bytes(1), fail: bytes(2), result: bytes(3), courseClear: bytes(4), courseFail: bytes(5) };
const beatoraja = {
  clear: bytes(11),
  fail: bytes(12),
  result: bytes(13),
  courseClear: bytes(14),
  courseFail: bytes(15),
};

/** The jingles a result picks from on the LR2 or built-in screen, by slot. */
function jinglesOf(
  family: Parameters<typeof resolveResultSoundSet>[0],
  courseJingles: boolean,
  sets: Parameters<typeof resolveResultSoundSet>[1],
): { clear?: Uint8Array | undefined; fail?: Uint8Array | undefined; result?: Uint8Array | undefined } {
  const { clear, fail, result } = resolveResultJingles([resolveResultSoundSet(family, sets)], courseJingles);
  return { clear: clear?.bytes, fail: fail?.bytes, result: result?.bytes };
}

describe('the jingles a result picks from its sound set', () => {
  it("plays the LR2 theme's jingles on an LR2 or built-in result", () => {
    expect(jinglesOf('lr2', false, { lr2, beatoraja })).toEqual({
      clear: lr2.clear,
      fail: lr2.fail,
      result: lr2.result,
    });
    expect(jinglesOf('default', true, { lr2, beatoraja })).toEqual({
      clear: lr2.courseClear,
      fail: lr2.courseFail,
      result: lr2.result,
    });
  });

  it("plays the beatoraja theme's jingles on a result that falls back from a beatoraja theme", () => {
    // A NONSTOP course has no beatoraja scene: its result shows on the built-in view with the theme's sound set.
    expect(jinglesOf('beatoraja', false, { lr2, beatoraja })).toEqual({
      clear: beatoraja.clear,
      fail: beatoraja.fail,
      result: beatoraja.result,
    });
    expect(jinglesOf('beatoraja', true, { lr2, beatoraja })).toEqual({
      clear: beatoraja.courseClear,
      fail: beatoraja.courseFail,
      result: beatoraja.result,
    });
  });

  it("keeps the beatoraja theme's set whole, and uses the LR2 set only when it has no result jingle", () => {
    expect(jinglesOf('beatoraja', true, { lr2, beatoraja: { result: bytes(13) } })).toEqual({
      result: bytes(13),
    });
    expect(jinglesOf('beatoraja', false, { lr2, beatoraja: { decide: bytes(10) } })).toEqual({
      clear: lr2.clear,
      fail: lr2.fail,
      result: lr2.result,
    });
  });
});

describe('resolveResultSoundSet', () => {
  it("is the LR2 theme's set on an LR2 or built-in result", () => {
    const set = resolveResultSoundSet('default', { lr2, beatoraja });
    expect(set.clear?.bytes).toBe(lr2.clear);
    expect(set.courseFail?.bytes).toBe(lr2.courseFail);
    expect(resolveResultSoundSet('lr2', { lr2, beatoraja }).fail?.bytes).toBe(lr2.fail);
  });

  it("is the beatoraja theme's set on a result that falls back from it, unless it has no result jingle", () => {
    expect(resolveResultSoundSet('beatoraja', { lr2, beatoraja }).clear?.bytes).toBe(beatoraja.clear);
    expect(resolveResultSoundSet('beatoraja', { lr2, beatoraja: { result: bytes(13) } })).toEqual({
      result: { bytes: bytes(13) },
    });
    expect(resolveResultSoundSet('beatoraja', { lr2, beatoraja: { decide: bytes(10) } }).clear?.bytes).toBe(lr2.clear);
  });

  it('is empty without any theme jingle', () => {
    expect(resolveResultSoundSet('default', { lr2: {}, beatoraja: {} })).toEqual({});
  });
});
