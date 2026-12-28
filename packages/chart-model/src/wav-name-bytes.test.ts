import { expect, test } from 'vite-plus/test';
import { wavNameBytePrefixOfText } from './wav-name-bytes.ts';

test('the text of an ASCII name tells its first two bytes', () => {
  expect(wavNameBytePrefixOfText('kick.wav')).toBe('6b69');
  expect(wavNameBytePrefixOfText('a')).toBe('61');
  expect(wavNameBytePrefixOfText('a あ.wav')).toBe('6120');
  expect(wavNameBytePrefixOfText('\t1')).toBe('0931');
});

test('any other spelling needs the bytes of the file', () => {
  expect(wavNameBytePrefixOfText('')).toBeUndefined();
  expect(wavNameBytePrefixOfText('あ.wav')).toBeUndefined();
  expect(wavNameBytePrefixOfText('aあ.wav')).toBeUndefined();
  expect(wavNameBytePrefixOfText('é')).toBeUndefined();
});
