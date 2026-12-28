import { describe, expect, it } from 'vite-plus/test';
import { resolveBeatorajaScreenOps } from './screen-ops.ts';

describe('resolveBeatorajaScreenOps', () => {
  it('lights 61 and 62 for a play that saves its score, and 60 alone for one that does not', () => {
    // `BooleanPropertyFactory` asks `isUpdateScore()` of both 61 and 62.
    expect(resolveBeatorajaScreenOps()).toEqual([50, 61, 62, 350]);
    expect(resolveBeatorajaScreenOps({ savesScore: true })).toEqual([50, 61, 62, 350]);
    expect(resolveBeatorajaScreenOps({ savesScore: false })).toEqual([50, 60, 350]);
  });

  it('tells a chart with a text file from one without, and neither without a chart', () => {
    expect(resolveBeatorajaScreenOps({ readme: true })).toEqual([50, 61, 62, 350, 175]);
    expect(resolveBeatorajaScreenOps({ readme: false })).toEqual([50, 61, 62, 350, 174]);
  });

  it('adds the play style', () => {
    expect(resolveBeatorajaScreenOps({ playStyle: 'DOUBLE' })).toEqual([50, 61, 62, 350, 10, 12]);
  });
});
