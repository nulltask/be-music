import { describe, expect, test } from 'vite-plus/test';
import { parseBMDSoundDefinition } from './bmd-sound.ts';

describe('parseBMDSoundDefinition', () => {
  test('reads a melodic and a drum definition', () => {
    expect(parseBMDSoundDefinition('P0 N60 V100 G48')).toEqual({
      drum: false,
      program: 0,
      bank: 0,
      note: 60,
      velocity: 100,
      gate: 48,
    });
    expect(parseBMDSoundDefinition('  D N36 ')).toEqual({ drum: true, bank: 0, note: 36 });
  });

  test('reads the bank, the pan and the curves', () => {
    expect(parseBMDSoundDefinition('P40 B128 N64 A0=0,96=127 W0=0,48=-200 E0=127,96=0 M0=0,24=64 C91=40,93=0')).toEqual(
      {
        drum: false,
        program: 40,
        bank: 128,
        note: 64,
        pan: [
          [0, 0],
          [96, 127],
        ],
        pitchBend: [
          [0, 0],
          [48, -200],
        ],
        expression: [
          [0, 127],
          [96, 0],
        ],
        modulation: [
          [0, 0],
          [24, 64],
        ],
        controllers: { 91: 40, 93: 0 },
      },
    );
    expect(parseBMDSoundDefinition('P1 N1 A64')?.pan).toBe(64);
  });

  test('takes everything else as a file name', () => {
    for (const value of [
      'hand.ogg',
      'P0.wav',
      'N60',
      'P0',
      'P0 D N60',
      'P0 N60 N61',
      'P128 N60',
      'P0 N128',
      'P0 N60 V0',
      'P0 N60 X1',
      'P0 N60 E0=128',
      'P0 N60 C128=1',
      'D1 N36',
      '',
    ]) {
      expect(parseBMDSoundDefinition(value), value).toBeUndefined();
    }
  });
});
