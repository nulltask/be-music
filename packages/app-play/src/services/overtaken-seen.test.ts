import { describe, expect, test } from 'vite-plus/test';
import { LEGACY_DX_RULESET_ID } from '@be-music/player-engine/ruleset';
import { OVERTAKEN_SEEN_STORAGE_KEY, OvertakenSeen, parseOvertakenSeen } from './overtaken-seen.ts';

function memory(stored: Record<string, string> = {}) {
  return {
    stored,
    getItem: (key: string) => stored[key] ?? null,
    setItem: (key: string, value: string) => void (stored[key] = value),
  };
}

describe('OvertakenSeen', () => {
  test('answers what was seen before, per account and ruleset, across visits', () => {
    const store = memory();
    const seen = new OvertakenSeen(() => store);
    expect(seen.open('me', 'lr2', 0)).toBeUndefined();
    expect(seen.open('me', 'lr2', 20)).toBe(0);
    expect(seen.open('me', 'beatoraja', 5)).toBeUndefined();
    expect(seen.open('other', 'lr2', 5)).toBeUndefined();
    const later = new OvertakenSeen(() => store);
    // A passing that left the list makes none of the older ones new again.
    expect(later.open('me', 'lr2', 10)).toBe(20);
    expect(later.open('me', 'lr2', 30)).toBe(20);
  });

  test('lasts the visit when storage is blocked', () => {
    const seen = new OvertakenSeen(() => {
      throw new Error('blocked');
    });
    expect(seen.open('me', 'lr2', 1)).toBeUndefined();
    expect(seen.open('me', 'lr2', 2)).toBe(1);
  });
});

test('parseOvertakenSeen leaves out what is malformed', () => {
  expect([...parseOvertakenSeen('{"a lr2":1,"b lr2":"2"}')]).toEqual([['a lr2', 1]]);
  // DX Mode's earlier id (ADR 0067).
  expect([...parseOvertakenSeen(`{"a ${LEGACY_DX_RULESET_ID}":3}`)]).toEqual([['a dx', 3]]);
  for (const raw of [null, '', '[]', 'x', '3']) expect(parseOvertakenSeen(raw).size).toBe(0);
  expect(OVERTAKEN_SEEN_STORAGE_KEY).toMatch(/^be-music\./);
});
