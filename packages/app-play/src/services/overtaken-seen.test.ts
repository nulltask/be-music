import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { OVERTAKEN_SEEN_STORAGE_KEY, OvertakenSeen, parseOvertakenSeen } from './overtaken-seen.ts';

// Without Web Locks a change is stored at once: these tests follow what one tab reads of another, not whose turn it is.
beforeEach(() => vi.stubGlobal('navigator', {}));
afterEach(() => void vi.unstubAllGlobals());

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

  test('keeps what two open tabs saw', () => {
    const store = memory();
    const first = new OvertakenSeen(() => store);
    const second = new OvertakenSeen(() => store);
    first.open('me', 'lr2', 20);
    expect(second.open('me', 'beatoraja', 5)).toBeUndefined();
    expect(second.open('me', 'lr2', 10)).toBe(20);
    const later = new OvertakenSeen(() => store);
    expect(later.open('me', 'lr2', 0)).toBe(20);
    expect(later.open('me', 'beatoraja', 0)).toBe(5);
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
  for (const raw of [null, '', '[]', 'x', '3']) expect(parseOvertakenSeen(raw).size).toBe(0);
  expect(OVERTAKEN_SEEN_STORAGE_KEY).toMatch(/^be-music\./);
});
