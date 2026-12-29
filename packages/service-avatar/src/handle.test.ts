import { expect, test } from 'vite-plus/test';
import { generateHandle } from './handle.ts';

test('joins an adjective, a noun and four digits with _', () => {
  expect(generateHandle(Uint32Array.of(0, 0, 0))).toBe('brave_beat_0000');
  expect(generateHandle(Uint32Array.of(19, 1, 120_427))).toBe('happy_note_0427');
  expect(generateHandle()).toMatch(/^[a-z]{3,5}_[a-z]{3,4}_\d{4}$/);
});

test('every pair of words fits the 15 characters of a handle, and no word repeats', () => {
  const adjectives = new Set<string>();
  const nouns = new Set<string>();
  // The words come round again at the length of each list: 63 adjectives and 46 nouns.
  for (let i = 0; i < 63 * 46; i++) {
    const handle = generateHandle(Uint32Array.of(i, i, i));
    expect(handle).toMatch(/^[a-z]{3,5}_[a-z]{3,4}_\d{4}$/);
    const [adjective, noun] = handle.split('_');
    adjectives.add(adjective!);
    nouns.add(noun!);
  }
  expect(adjectives.size).toBe(63);
  expect(nouns.size).toBe(46);
});
