import { describe, expect, test } from 'vite-plus/test';
import { ThemeRequests } from './theme-requests.ts';

describe('ThemeRequests', () => {
  test('the theme picked last replaces the ones picked before it', () => {
    const requests = new ThemeRequests<string>();
    const first = requests.pick();
    const second = requests.pick();
    expect([first.current, second.current]).toEqual([false, true]);
  });

  test('a theme dropped replaces the one dropped before it, and no pick until it is confirmed', () => {
    const requests = new ThemeRequests<string>();
    const pick = requests.pick();
    const first = requests.drop();
    const second = requests.drop();
    expect([pick.current, first.current, second.current]).toEqual([true, false, true]);
    requests.wait('dropped');
    expect([requests.hasWaiting, pick.current]).toEqual([true, true]);
    const taken = requests.take()!;
    expect(taken.theme).toBe('dropped');
    expect([requests.hasWaiting, pick.current, taken.request.current]).toEqual([false, false, true]);
    expect(requests.take()).toBeUndefined();
    expect(taken.request.current).toBe(true);
  });

  test('a theme picked after a drop replaces it, loaded or not', () => {
    const requests = new ThemeRequests<string>();
    requests.drop();
    requests.wait('dropped');
    const loading = requests.drop();
    requests.pick();
    expect([requests.hasWaiting, loading.current]).toEqual([false, false]);
  });
});
