import { describe, expect, test } from 'vite-plus/test';
import type { ConversionSource } from './batch.ts';
import {
  batchingConverter,
  byteBudget,
  containerConverter,
  CONVERTER_INSTANCES,
  CONVERTER_REST_MAX_MS,
  CONVERTER_REST_MS,
  CONVERTER_WAIT_MS,
  isConverterUnavailable,
  VIDEO_POLL_MS,
  videoPollDelayMs,
  type BatchConverter,
} from './converter.ts';
import { MAX_CONVERSION_INPUT_BYTES } from './recipes.ts';

/** An instance that converts a batch when the test lets it, and records what it was given. */
function manualInstance(refused: (source: ConversionSource) => boolean = () => false) {
  const batches: ConversionSource[][] = [];
  const releases: (() => void)[] = [];
  const instance: BatchConverter = {
    async convertBatch(sources) {
      batches.push([...sources]);
      await new Promise<void>((release) => releases.push(release));
      return sources.map((source) =>
        source.recipeIds.map((recipeId) =>
          refused(source)
            ? { failed: 'ffmpeg exited with 1: bad' }
            : new TextEncoder().encode(`${recipeId}:${source.bytes[0]}`),
        ),
      );
    },
  };
  return { instance, batches, release: () => releases.shift()!() };
}

const turn = () => new Promise((resolve) => setTimeout(resolve, 0));
const textOf = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe('batchingConverter', () => {
  test('sends the recipes asked of one file together, and gathers the calls that wait into the next batch', async () => {
    const { instance, batches, release } = manualInstance();
    const converter = batchingConverter([instance]);
    const files = Array.from({ length: 4 }, (_, index) => new Uint8Array([index]));
    const first = Promise.all([
      converter.convert('opus', 'wav', files[0]!),
      converter.convert('ogg', 'wav', files[0]!),
    ]);
    await turn();
    const later = files
      .slice(1)
      .flatMap((bytes) => [converter.convert('opus', 'wav', bytes), converter.convert('ogg', 'wav', bytes)]);
    await turn();
    expect(batches).toHaveLength(1);
    expect(batches[0]).toEqual([{ inputExtension: 'wav', bytes: files[0], recipeIds: ['opus', 'ogg'] }]);
    release();
    expect((await first).map(textOf)).toEqual(['opus:0', 'ogg:0']);
    await turn();
    expect(batches[1]!.map((source) => [source.bytes[0], source.recipeIds])).toEqual([
      [1, ['opus', 'ogg']],
      [2, ['opus', 'ogg']],
      [3, ['opus', 'ogg']],
    ]);
    release();
    expect((await Promise.all(later)).map(textOf)).toEqual(['opus:1', 'ogg:1', 'opus:2', 'ogg:2', 'opus:3', 'ogg:3']);
  });

  test('sends a batch whose instance had no Container to another, and rests that instance', async () => {
    const unavailable = new Error('There is no container instance that can be provided to this Durable Object');
    let asked = 0;
    const down: BatchConverter = {
      convertBatch: () => {
        asked += 1;
        return Promise.reject(unavailable);
      },
    };
    const { instance, batches, release } = manualInstance();
    const wakes: { ms: number; wake: () => void }[] = [];
    const converter = batchingConverter([down, instance], {
      now: () => 0,
      sleep: (ms) => new Promise((wake) => wakes.push({ ms, wake })),
    });
    const first = converter.convert('opus', 'wav', new Uint8Array([1]));
    await turn();
    // The batch went back and left on the other instance, while the first rests.
    expect(asked).toBe(1);
    expect(batches.map((batch) => batch.map((source) => source.bytes[0]))).toEqual([[1]]);
    expect(wakes.map((entry) => entry.ms)).toEqual([CONVERTER_REST_MS]);
    release();
    expect(textOf(await first)).toBe('opus:1');
    // A resting instance is not asked; the other takes the next batch.
    const second = converter.convert('opus', 'wav', new Uint8Array([2]));
    await turn();
    expect(asked).toBe(1);
    release();
    expect(textOf(await second)).toBe('opus:2');
    // Rested, it is asked again, and rests twice as long when it still has none.
    wakes[0]!.wake();
    const third = converter.convert('opus', 'wav', new Uint8Array([3]));
    await turn();
    expect(asked).toBe(2);
    expect(wakes.map((entry) => entry.ms)).toEqual([CONVERTER_REST_MS, CONVERTER_REST_MS * 2]);
    release();
    expect(textOf(await third)).toBe('opus:3');
  });

  test('fails the conversion when no instance had a Container for long enough', async () => {
    const unavailable = new Error('There is no container instance that can be provided to this Durable Object');
    let time = 0;
    let asked = 0;
    const down: BatchConverter = {
      convertBatch: () => {
        asked += 1;
        return Promise.reject(unavailable);
      },
    };
    const converter = batchingConverter([down], {
      now: () => time,
      sleep: async (ms) => {
        time += ms;
      },
    });
    await expect(converter.convert('opus', 'wav', new Uint8Array([1]))).rejects.toBe(unavailable);
    expect(time).toBeGreaterThanOrEqual(CONVERTER_WAIT_MS);
    expect(time).toBeLessThan(CONVERTER_WAIT_MS + CONVERTER_REST_MAX_MS);
    expect(asked).toBeGreaterThan(5);
  });

  test('rejects a batch at once for any other failure of its instance', async () => {
    const broken = new Error('The connection was lost.');
    const converter = batchingConverter([{ convertBatch: () => Promise.reject(broken) }], {
      sleep: () => Promise.reject(new Error('It must not rest.')),
    });
    await expect(converter.convert('opus', 'wav', new Uint8Array([1]))).rejects.toBe(broken);
    expect(isConverterUnavailable(broken)).toBe(false);
    expect(isConverterUnavailable(new Error('There is no container instance that can be provided'))).toBe(true);
    expect(isConverterUnavailable(new Error('The Container did not start: exited with 1'))).toBe(true);
    // An instance of before a deployment, which does not know a recipe yet.
    expect(isConverterUnavailable(new Error('No such recipe: web-webp-0'))).toBe(true);
    expect(isConverterUnavailable(new Error('ffmpeg exited with 1: No such recipe: x'))).toBe(false);
  });

  test('keeps a batch to its files and bytes, and lets a file larger than the limit go alone', async () => {
    const { instance, batches, release } = manualInstance();
    const converter = batchingConverter([instance], { sources: 2, bytes: 10 });
    const sizes = [1, 20, 6, 6, 1, 1, 1];
    const calls = sizes.map((size, index) => converter.convert('opus', 'wav', new Uint8Array(size).fill(index)));
    for (let done = 0; done < 4; done += 1) {
      await turn();
      release();
    }
    await Promise.all(calls);
    // The oldest call always leaves; a later one joins it when it fits.
    expect(batches.map((batch) => batch.map((source) => source.bytes.length))).toEqual([[1, 6], [20], [6, 1], [1, 1]]);
  });

  test('spreads batches over the free instances', async () => {
    const one = manualInstance();
    const two = manualInstance();
    const converter = batchingConverter([one.instance, two.instance]);
    const a = converter.convert('opus', 'wav', new Uint8Array([1]));
    await turn();
    const b = converter.convert('opus', 'wav', new Uint8Array([2]));
    await turn();
    expect([one.batches.length, two.batches.length]).toEqual([1, 1]);
    one.release();
    two.release();
    expect((await Promise.all([a, b])).map(textOf)).toEqual(['opus:1', 'opus:2']);
  });

  test('rejects only the file FFmpeg refuses, and every call of a batch that did not run', async () => {
    const refusing = manualInstance((source) => source.bytes[0] === 2);
    const converter = batchingConverter([refusing.instance]);
    const good = converter.convert('opus', 'wav', new Uint8Array([1]));
    const bad = converter.convert('opus', 'wav', new Uint8Array([2]));
    await turn();
    refusing.release();
    expect(textOf(await good)).toBe('opus:1');
    await expect(bad).rejects.toThrow('ffmpeg exited with 1');

    const failing = batchingConverter([{ convertBatch: () => Promise.reject(new Error('Network connection lost.')) }]);
    const calls = [
      failing.convert('opus', 'wav', new Uint8Array([1])),
      failing.convert('ogg', 'wav', new Uint8Array([2])),
    ];
    for (const call of calls) await expect(call).rejects.toThrow('Network connection lost.');
    // The instance is free again afterwards.
    await expect(failing.convert('opus', 'wav', new Uint8Array([3]))).rejects.toThrow('Network connection lost.');
  });

  test('does not send a file over the conversion limit', async () => {
    const { instance, batches } = manualInstance();
    const converter = batchingConverter([instance]);
    await expect(
      converter.convert('opus', 'wav', { length: MAX_CONVERSION_INPUT_BYTES + 1 } as Uint8Array),
    ).rejects.toThrow('is not converted');
    expect(batches).toEqual([]);
  });
});

describe('containerConverter', () => {
  test('converts on the named instances in turn', async () => {
    const names: string[] = [];
    const converter = containerConverter({
      idFromName: (name) => name as unknown as DurableObjectId,
      get: (id) => ({
        convertBatch: async (sources) => {
          names.push(String(id));
          await turn();
          return sources.map((source) => source.recipeIds.map(() => new Uint8Array([9])));
        },
      }),
    });
    const calls: Promise<Uint8Array>[] = [];
    for (let index = 0; index < CONVERTER_INSTANCES; index += 1) {
      calls.push(converter.convert('opus', 'wav', new Uint8Array([index])));
      await Promise.resolve();
    }
    await Promise.all(calls);
    expect(names).toEqual(Array.from({ length: CONVERTER_INSTANCES }, (_, index) => `converter-${index}`));
  });
});

describe('byteBudget', () => {
  test('holds tasks back while the bytes held would pass the limit, in the order asked', async () => {
    const holding = byteBudget(10);
    const running = new Set<string>();
    const order: string[] = [];
    const ends = new Map<string, () => void>();
    const start = (name: string, weight: number) =>
      holding(weight, async () => {
        running.add(name);
        order.push(name);
        await new Promise<void>((end) => ends.set(name, end));
        running.delete(name);
      });
    const tasks = [start('a', 6), start('b', 4), start('c', 30), start('d', 1)];
    await turn();
    expect([...running]).toEqual(['a', 'b']);
    ends.get('a')!();
    await turn();
    // The next in line is too large to join: nothing passes it.
    expect([...running]).toEqual(['b']);
    ends.get('b')!();
    await turn();
    // Alone, a task over the limit runs.
    expect([...running]).toEqual(['c']);
    ends.get('c')!();
    await turn();
    ends.get('d')!();
    await Promise.all(tasks);
    expect(order).toEqual(['a', 'b', 'c', 'd']);
  });

  test('gives the bytes back when a task fails', async () => {
    const holding = byteBudget(1);
    await expect(holding(1, () => Promise.reject(new Error('no')))).rejects.toThrow('no');
    expect(await holding(1, async () => 'ran')).toBe('ran');
  });
});

describe('videoPollDelayMs', () => {
  test('looks again soon at first and settles at the longest pause', () => {
    expect([1, 2, 3, 4, 5, 6].map((look) => videoPollDelayMs(look))).toEqual([1000, 1500, 2250, 3375, 5000, 5000]);
    expect(videoPollDelayMs(40)).toBe(VIDEO_POLL_MS);
    // A converter that asks for a shorter pause is never waited for longer than that.
    expect(videoPollDelayMs(1, 10)).toBe(10);
  });
});
