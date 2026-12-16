import { describe, expect, test } from 'vite-plus/test';
import { isSampleTriggerChannel } from './channels.ts';
import { classifyExtensionChannel, isExtensionChannel } from './extension-channels.ts';

describe('classifyExtensionChannel', () => {
  test('maps the lane families onto the playable lane of their side', () => {
    expect(classifyExtensionChannel('F1')).toEqual({ kind: 'potion', lane: '11' });
    expect(classifyExtensionChannel('G9')).toEqual({ kind: 'potion', lane: '29' });
    expect(classifyExtensionChannel('H6')).toEqual({ kind: 'dummy-tap', lane: '16' });
    expect(classifyExtensionChannel('I2')).toEqual({ kind: 'dummy-tap', lane: '22' });
    expect(classifyExtensionChannel('J3')).toEqual({ kind: 'dummy-long', lane: '13' });
    expect(classifyExtensionChannel('K3')).toEqual({ kind: 'dummy-long', lane: '23' });
    expect(classifyExtensionChannel('L4')).toEqual({ kind: 'dummy-mine', lane: '14' });
    expect(classifyExtensionChannel('M4')).toEqual({ kind: 'dummy-mine', lane: '24' });
    expect(classifyExtensionChannel('N5')).toEqual({ kind: 'dummy-potion', lane: '15' });
    expect(classifyExtensionChannel('O5')).toEqual({ kind: 'dummy-potion', lane: '25' });
  });

  test('reads the system channels', () => {
    expect(classifyExtensionChannel('ST')).toEqual({ kind: 'barline' });
    expect(classifyExtensionChannel('SF')).toEqual({ kind: 'free-zone', lane: '17' });
    expect(classifyExtensionChannel('SG')).toEqual({ kind: 'free-zone-long', lane: '17' });
    expect(classifyExtensionChannel('SH')).toEqual({ kind: 'free-zone', lane: '27' });
    expect(classifyExtensionChannel('SI')).toEqual({ kind: 'free-zone-long', lane: '27' });
  });

  test('accepts lowercase and leaves every other channel alone', () => {
    expect(classifyExtensionChannel('f1')).toEqual({ kind: 'potion', lane: '11' });
    for (const channel of ['11', 'D1', 'E9', 'F0', 'FA', 'P1', 'SC', 'SP', 'SA', '01', 'A6', 'F']) {
      expect(classifyExtensionChannel(channel), channel).toBeUndefined();
      expect(isExtensionChannel(channel), channel).toBe(false);
    }
    expect(isExtensionChannel('ST')).toBe(true);
  });

  test('none of them triggers a keysound of its own', () => {
    for (const channel of [
      'F1',
      'G9',
      'H1',
      'I1',
      'J1',
      'K1',
      'L1',
      'M1',
      'N1',
      'O9',
      'ST',
      'SF',
      'SG',
      'SH',
      'SI',
      'st',
    ]) {
      expect(isSampleTriggerChannel(channel), channel).toBe(false);
    }
    for (const channel of ['01', '11', 'F0', 'P1', 'SA']) {
      expect(isSampleTriggerChannel(channel), channel).toBe(true);
    }
  });
});
