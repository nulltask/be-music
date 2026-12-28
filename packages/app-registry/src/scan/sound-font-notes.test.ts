import { parseBMDSoundDefinition } from '@be-music/chart-model';
import { describe, expect, test } from 'vite-plus/test';
import { soundFontNoteOf } from './sound-font-notes.ts';

function noteOf(text: string): string {
  return soundFontNoteOf(parseBMDSoundDefinition(text)!);
}

describe('soundFontNoteOf', () => {
  test('keeps the instrument, the note and the velocity', () => {
    expect(noteOf('P48 B16 N65 V70 G96 A89 E0=127,72=0 C1=32,7=90,91=64,93=48')).toBe('P48 B16 N65 V70');
  });

  test('writes a drum sound with D and leaves out a velocity the definition does not give', () => {
    expect(noteOf('D N38')).toBe('D B0 N38');
  });

  test('gives text the definition parser reads back as the same sound', () => {
    const text = noteOf('P25 N64 V100 G96 A32 W0=-110,24=0');
    expect(parseBMDSoundDefinition(text)).toEqual({ drum: false, program: 25, bank: 0, note: 64, velocity: 100 });
  });

  test('gives the same text for definitions that differ only in how the samples sound', () => {
    expect(noteOf('P0 N60 V100 G48')).toBe(noteOf('P0 N60 V100 G96 A0 C7=90'));
  });
});
