import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { configureBGAVideoWorkers, openBGAVideoStream, type BGAVideoWorker } from './stream.ts';

/** The inputs of the decode workers started, in order, each with what ends it. */
let started: { readonly input: Blob; readonly worker: BGAVideoWorker }[] = [];

beforeEach(() => {
  started = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('')),
  );
  vi.stubGlobal('location', { href: 'http://localhost/' });
  configureBGAVideoWorkers({
    createDecodeWorker: () => {
      const worker: BGAVideoWorker = {
        postMessage: (message) => started.push({ input: (message as { input: Blob }).input, worker }),
        terminate: () => {},
        onmessage: null,
        onerror: null,
      };
      return worker;
    },
    createEncodeWorker: () => {
      throw new Error('libx264 encodes here');
    },
  });
});
afterEach(() => {
  configureBGAVideoWorkers(undefined);
  vi.unstubAllGlobals();
});

test('a video of a later screen does not wait for those on screen, which run two at a time', async () => {
  const names = new Map<Blob, string>();
  const open = (name: string, ahead?: boolean) => {
    const source = new Blob([name]);
    names.set(source, name);
    openBGAVideoStream(source, `${name}.avi`, { useWebCodecs: false, ...(ahead ? { ahead } : {}) });
  };
  const running = () => started.map(({ input }) => names.get(input));
  const finish = (name: string) =>
    started.find(({ input }) => names.get(input) === name)!.worker.onmessage!(
      new MessageEvent('message', { data: { type: 'done', frames: 1 } }),
    );

  for (const name of ['select 1', 'select 2', 'select 3']) open(name);
  for (const name of ['decide 1', 'decide 2']) open(name, true);
  await vi.waitFor(() => expect(running()).toHaveLength(3));
  expect(running()).toEqual(['select 1', 'select 2', 'decide 1']);
  finish('decide 1');
  await vi.waitFor(() => expect(running()).toHaveLength(4));
  expect(running().at(-1)).toBe('decide 2');
  finish('select 1');
  await vi.waitFor(() => expect(running()).toHaveLength(5));
  expect(running().at(-1)).toBe('select 3');
  for (const name of ['select 2', 'select 3', 'decide 2']) finish(name);
});
