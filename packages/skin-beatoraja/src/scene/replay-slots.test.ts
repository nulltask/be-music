import { describe, expect, it } from 'vite-plus/test';
import {
  beatorajaReplayAutoSaveIndex,
  beatorajaReplayAutoSaveSlot,
  beatorajaReplayButtonSlot,
  resolveBeatorajaResultReplayOps,
  resolveBeatorajaSelectReplayOps,
  stepBeatorajaReplayAutoSave,
} from './replay-slots.ts';

describe('replay slot ops', () => {
  it('names the slot of a replay button', () => {
    expect([19, 316, 317, 318, 15].map(beatorajaReplayButtonSlot)).toEqual([0, 1, 2, 3, undefined]);
  });

  it('lights none, exists or saved per slot on a result screen', () => {
    expect(resolveBeatorajaResultReplayOps(['none', 'exists', 'saved', 'none'])).toEqual([196, 1197, 1201, 1202]);
  });

  it('lights none or exists per slot on the select screen, and the slot picked', () => {
    expect(resolveBeatorajaSelectReplayOps([true, false, false, true], 3)).toEqual([197, 1196, 1199, 1203, 1208]);
    expect(resolveBeatorajaSelectReplayOps([false, false, false, false], -1)).toEqual([196, 1196, 1199, 1202]);
  });
});

describe('replay auto-save rules (321-324)', () => {
  it("names a button's slot and its rule's place in beatoraja's list", () => {
    expect([320, 321, 324, 325].map(beatorajaReplayAutoSaveSlot)).toEqual([undefined, 0, 3, undefined]);
    expect(beatorajaReplayAutoSaveIndex(321, ['always'])).toBe(10);
    expect(beatorajaReplayAutoSaveIndex(322, ['always'])).toBe(0);
    expect(beatorajaReplayAutoSaveIndex(323, undefined)).toBe(0);
    expect(beatorajaReplayAutoSaveIndex(316, ['always'])).toBeUndefined();
  });

  it("shows LR2's own rules on the image of a clear lamp as good as the best", () => {
    expect(beatorajaReplayAutoSaveIndex(321, ['lr2:clear'])).toBe(8);
    expect(beatorajaReplayAutoSaveIndex(321, ['lr2:full-combo'])).toBe(8);
  });

  it("steps through beatoraja's rules either way round, from the image shown", () => {
    expect(stepBeatorajaReplayAutoSave('never', 1)).toBe('score-update');
    expect(stepBeatorajaReplayAutoSave('never', -1)).toBe('always');
    expect(stepBeatorajaReplayAutoSave('always', 1)).toBe('never');
    expect(stepBeatorajaReplayAutoSave('lr2:full-combo', 1)).toBe('any-update');
  });
});
