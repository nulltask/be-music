import { expect, test } from 'vite-plus/test';
import { optionDefault } from './option-defaults.ts';

test('the startup defaults preserve false, zero and empty strings from the layout', () => {
  expect(optionDefault('autoPlay')).toBe(false);
  expect(optionDefault('judgeTimingMs')).toBe(0);
  expect(optionDefault('musicURL')).toBe('');
  expect(optionDefault('gauge')).toBe('GROOVE');
});

test('a new player gets one top speed for every chart, FAST / SLOW and a pause on blur', () => {
  expect(optionDefault('hsFix')).toBe('MAXBPM');
  expect(optionDefault('judgeDetail')).toBe('FAST_SLOW');
  expect(optionDefault('autoPauseOnBlur')).toBe(true);
});

test('static defaults reject commands, runtime policies and unknown options', () => {
  for (const id of ['resetSettings', 'workers', 'unknown']) expect(() => optionDefault(id)).toThrow(id);
});
