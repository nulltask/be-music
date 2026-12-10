import { describe, expect, test } from 'vite-plus/test';
import {
  batched,
  namespaceRelays,
  relayedStore,
  relayOver,
  RELAY_BATCH_ITEMS,
  RELAY_INSTANCES,
  type BlobRelay,
} from './relay.ts';

const bytesOf = (text: string) => new TextEncoder().encode(text);
const textOf = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const turn = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A bucket in memory that records its writes and how many calls it had in flight. */
function fakeBucket(objects: Record<string, string> = {}) {
  const stored = new Map<string, Uint8Array>(Object.entries(objects).map(([key, text]) => [key, bytesOf(text)]));
  const puts: { key: string; sha256?: string; contentType?: string }[] = [];
  const flight = { now: 0, most: 0 };
  const call = async <T>(task: () => T): Promise<T> => {
    flight.now += 1;
    flight.most = Math.max(flight.most, flight.now);
    await turn();
    flight.now -= 1;
    return task();
  };
  const bucket = {
    get: (key: string) =>
      call(() => {
        const bytes = stored.get(key);
        return bytes === undefined ? null : { arrayBuffer: async () => bytes.slice().buffer };
      }),
    head: (key: string) => call(() => (stored.has(key) ? { size: stored.get(key)!.length } : null)),
    put: (key: string, bytes: Uint8Array, options: { sha256?: string; httpMetadata?: { contentType?: string } }) =>
      call(() => {
        stored.set(key, bytes);
        puts.push({
          key,
          ...(options.sha256 === undefined ? {} : { sha256: options.sha256 }),
          ...(options.httpMetadata?.contentType === undefined ? {} : { contentType: options.httpMetadata.contentType }),
        });
      }),
  } as unknown as R2Bucket;
  return { bucket, stored, puts, flight };
}

describe('relayOver', () => {
  test('copies staged uploads into blobs, checked by their SHA-256, and returns their bytes in order', async () => {
    const staging = fakeBucket(Object.fromEntries(Array.from({ length: 10 }, (_, n) => [`up/${n}`, `file ${n}`])));
    const artifacts = fakeBucket();
    const relay = relayOver(staging.bucket, artifacts.bucket);
    const items = Array.from({ length: 10 }, (_, n) => ({
      from: `up/${n}`,
      to: `blobs/${n}`,
      sha256: `h${n}`,
      size: 6,
    }));
    expect((await relay.copy(items)).map(textOf)).toEqual(items.map((_, n) => `file ${n}`));
    expect(textOf(artifacts.stored.get('blobs/7')!)).toBe('file 7');
    expect(artifacts.puts).toContainEqual({ key: 'blobs/3', sha256: 'h3', contentType: 'application/octet-stream' });
    // With the connections one invocation has.
    expect(staging.flight.most).toBe(6);
  });

  test('refuses an upload that is missing or has another size', async () => {
    const relay = relayOver(fakeBucket({ 'up/a': 'abc' }).bucket, fakeBucket().bucket);
    await expect(relay.copy([{ from: 'up/x', to: 'blobs/x', sha256: 'h', size: 1 }])).rejects.toThrow('is missing');
    await expect(relay.copy([{ from: 'up/a', to: 'blobs/a', sha256: 'h', size: 9 }])).rejects.toThrow('3 bytes, not 9');
  });

  test('stores blobs with their media type and tells the sizes of what is stored', async () => {
    const artifacts = fakeBucket({ 'blobs/old': 'four' });
    const relay = relayOver(fakeBucket().bucket, artifacts.bucket);
    await relay.put([{ key: 'blobs/new', bytes: bytesOf('opus'), sha256: 'h', contentType: 'audio/ogg' }]);
    expect(artifacts.puts).toEqual([{ key: 'blobs/new', sha256: 'h', contentType: 'audio/ogg' }]);
    expect(await relay.sizes(['blobs/old', 'blobs/none', 'blobs/new'])).toEqual([4, null, 4]);
  });
});

describe('batched', () => {
  test('gathers the calls that wait into batches of the given items and bytes, one a runner at a time', async () => {
    const batches: number[][] = [];
    const releases: (() => void)[] = [];
    const runner = async (items: number[]) => {
      batches.push(items);
      await new Promise<void>((release) => releases.push(release));
      return items.map((item) => item * 2);
    };
    const call = batched([runner], { items: 3, bytes: 10, weigh: (item: number) => item });
    const results = [1, 2, 20, 4, 4, 4, 1].map((item) => call(item));
    for (let done = 0; done < 4; done += 1) {
      await turn();
      releases.shift()!();
    }
    expect(await Promise.all(results)).toEqual([2, 4, 40, 8, 8, 8, 2]);
    // The oldest call always leaves, alone when it is over the limit.
    expect(batches).toEqual([[1, 2], [20], [4, 4], [4, 1]]);
  });

  test('uses every runner, and rejects the calls of a batch that fails', async () => {
    const seen: string[] = [];
    const runner = (name: string) => async (items: string[]) => {
      seen.push(name);
      await turn();
      if (items.includes('bad')) throw new Error('no');
      return items;
    };
    const call = batched([runner('a'), runner('b')], { items: 1 });
    const results = await Promise.allSettled(['x', 'bad', 'y'].map((item) => call(item)));
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
    expect(seen.slice(0, 2)).toEqual(['a', 'b']);
  });
});

describe('relayedStore', () => {
  test('spreads single calls over the relays in batches', async () => {
    const staging = fakeBucket(Object.fromEntries(Array.from({ length: 100 }, (_, n) => [`up/${n}`, `file ${n}`])));
    const artifacts = fakeBucket();
    const calls = { copy: [] as number[], put: [] as number[], sizes: [] as number[] };
    const relays: BlobRelay[] = Array.from({ length: 3 }, () => {
      const relay = relayOver(staging.bucket, artifacts.bucket);
      return {
        copy: (items) => (calls.copy.push(items.length), relay.copy(items)),
        put: (items) => (calls.put.push(items.length), relay.put(items)),
        sizes: (keys) => (calls.sizes.push(keys.length), relay.sizes(keys)),
      };
    });
    const store = relayedStore(relays);
    const copied = await Promise.all(
      Array.from({ length: 100 }, (_, n) =>
        store.copy({ from: `up/${n}`, to: `blobs/${n}`, sha256: `h${n}`, size: `file ${n}`.length }),
      ),
    );
    expect(textOf(copied[42]!)).toBe('file 42');
    expect(calls.copy.reduce((total, count) => total + count, 0)).toBe(100);
    expect(Math.max(...calls.copy)).toBe(RELAY_BATCH_ITEMS);
    // Three relays at once, each with its own connections.
    expect(staging.flight.most).toBeGreaterThan(6);
    await store.put({ key: 'blobs/out', bytes: bytesOf('ogg'), sha256: 'h', contentType: 'audio/ogg' });
    expect(await Promise.all([store.size('blobs/out'), store.size('blobs/1'), store.size('blobs/none')])).toEqual([
      3,
      6,
      null,
    ]);
    expect(calls.sizes).toEqual([3]);
  });
});

describe('namespaceRelays', () => {
  test('names a fixed set of relays', async () => {
    const names: string[] = [];
    const relay = relayOver(fakeBucket().bucket, fakeBucket().bucket);
    const relays = namespaceRelays({
      idFromName: (name) => name as unknown as DurableObjectId,
      get: (id) => (names.push(String(id)), relay),
    });
    expect(relays).toHaveLength(RELAY_INSTANCES);
    await Promise.all(relays.map((each) => each.sizes(['blobs/x'])));
    expect(names).toEqual(Array.from({ length: RELAY_INSTANCES }, (_, index) => `relay-${index}`));
  });
});
