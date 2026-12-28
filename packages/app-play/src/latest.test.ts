import { expect, test } from 'vite-plus/test';
import { Latest } from './latest.ts';

test('a request is current until a newer one begins', () => {
  const latest = new Latest();
  const first = latest.begin();
  expect(first.current).toBe(true);
  const second = latest.begin();
  expect([first.current, second.current]).toEqual([false, true]);
});

test('what finishes last is installed only when it was asked for last', async () => {
  const latest = new Latest();
  let finishSlow!: () => void;
  const slow = new Promise<void>((resolve) => (finishSlow = resolve));
  const installed: string[] = [];
  const load = async (name: string, wait: Promise<void>) => {
    const request = latest.begin();
    await wait;
    if (request.current) installed.push(name);
  };
  const first = load('slow', slow);
  await load('quick', Promise.resolve());
  finishSlow();
  await first;
  expect(installed).toEqual(['quick']);
});

test('requests for different things do not touch each other', () => {
  const skin = new Latest().begin();
  new Latest().begin();
  expect(skin.current).toBe(true);
});
