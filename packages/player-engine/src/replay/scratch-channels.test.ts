import { describe, expect, test } from 'vite-plus/test';
import { resolveScratchChannels } from './scratch-channels.ts';

describe('resolveScratchChannels', () => {
  test('reads the scratch lanes of the layout a lane-mode label names', () => {
    expect([...resolveScratchChannels('7 KEY SP')]).toEqual(['16']);
    expect([...resolveScratchChannels('14 KEY DP')]).toEqual(['16', '26']);
    expect([...resolveScratchChannels('5 KEY DP')]).toEqual(['16', '26']);
    expect([...resolveScratchChannels('9 KEY (PMS-STD)')]).toEqual([]);
  });

  test('reads a layout without a scratch lane, and FOOTPEDAL as 7 KEY', () => {
    expect([...resolveScratchChannels('48 KEY DP')]).toEqual([]);
    expect([...resolveScratchChannels('FOOTPEDAL')]).toEqual(['16']);
  });
});
