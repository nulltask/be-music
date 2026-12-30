import { describe, expect, test } from 'vite-plus/test';
import { resolveAutoScratchChannels, resolveAutoScratchSides } from './auto-scratch.ts';

describe('per-side AUTO SCRATCH', () => {
  test('keeps independent switches and falls back to the combined setting', () => {
    expect(resolveAutoScratchSides({})).toEqual({ p1: false, p2: false });
    expect(resolveAutoScratchSides({ autoScratch: true })).toEqual({ p1: true, p2: true });
    expect(resolveAutoScratchSides({ autoScratch: true, autoScratch1P: false })).toEqual({ p1: false, p2: true });
    expect(resolveAutoScratchSides({ autoScratch1P: true, autoScratch2P: false })).toEqual({ p1: true, p2: false });
  });
  test('selects only the enabled side among the chart’s actual scratch channels', () => {
    const channels = (p1: boolean, p2: boolean, scratches: string[]) => [
      ...resolveAutoScratchChannels({ p1, p2 }, scratches),
    ];
    expect(channels(true, false, ['16', '26'])).toEqual(['16']);
    expect(channels(false, true, ['16', '26'])).toEqual(['26']);
    expect(channels(true, true, ['16', '26'])).toEqual(['16', '26']);
    expect(channels(true, true, [])).toEqual([]);
    expect(channels(true, false, ['1P', '1Q', '2P', '2Q'])).toEqual(['1P', '1Q']);
  });
});
