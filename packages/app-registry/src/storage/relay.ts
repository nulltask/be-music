import { blobSize } from '../storage/blob-read.ts';
import { runWithConcurrency } from '@be-music/shared-utils/core';

/**
 * R2 calls spread over Durable Objects (docs/registry-spec.md section 5.4). A Worker invocation has six connections
 * to R2 at once, and a preparation makes a few calls for every file of a draft: past everything else, its time is
 * those calls waiting for one of six connections. A call to a Durable Object is an invocation of its own, with six
 * connections of its own, so a job hands batches of its small reads and writes to a few relays and has several times
 * as many in flight. The bytes travel over RPC; a relay keeps nothing.
 */

/** A staged upload to store as a blob: R2 checks `sha256` on the way in. */
export interface RelayCopy {
  from: string;
  to: string;
  sha256: string;
  size: number;
}

/** An immutable file or a reference to a range of a stored bundle. */
export type RelayPut =
  | { key: string; bytes: Uint8Array; sha256: string; contentType: string }
  | { key: string; slice: Record<string, string> };

/** Preserve existing full blobs and the first usable location of a file shared by several bundles. */
export async function storeSlice(bucket: R2Bucket, key: string, slice: Record<string, string>) {
  const stored = await bucket.put(key, new Uint8Array(), { onlyIf: { etagDoesNotMatch: '*' }, customMetadata: slice });
  if (stored === null && (await blobSize(bucket, key)) !== Number(slice.length)) {
    throw new Error(`Existing blob ${key} is unavailable.`);
  }
}

/** One relay: each call is a batch, which it works through with its own connections. */
export interface BlobRelay {
  /** Copies staged uploads into the artifacts bucket and returns each one's bytes, in the order given. */
  copy(items: readonly RelayCopy[]): Promise<Uint8Array[]>;
  /** Stores blobs in the artifacts bucket. */
  put(items: readonly RelayPut[]): Promise<void>;
  /** The size of each key's object in the artifacts bucket; null where none is stored. */
  sizes(keys: readonly string[]): Promise<(number | null)[]>;
}

/** R2 calls one invocation has in flight: the connections it may have open. */
const CONNECTIONS = 6;

/** Relays a job spreads its calls over. */
export const RELAY_INSTANCES = 8;

/** Files in one batch, and their bytes together: a batch is one RPC call there and, for a copy, one back. */
export const RELAY_BATCH_ITEMS = 24;
export const RELAY_BATCH_BYTES = 8 * 1024 * 1024;

/** The largest file a relay carries; a larger one is streamed by the job itself. */
export const RELAY_FILE_MAX_BYTES = 4 * 1024 * 1024;

/** Keys in one batch of `sizes`. */
export const RELAY_BATCH_KEYS = 96;

/** Files a job has with the relays at once: two batches a relay, so each finds its next one waiting. */
export const RELAY_FILES_IN_FLIGHT = RELAY_INSTANCES * RELAY_BATCH_ITEMS * 2;

/** What a relay does, over the two buckets: the Durable Object's body, and a relay for a test. */
export function relayOver(staging: R2Bucket, artifacts: R2Bucket): BlobRelay {
  return {
    async copy(items) {
      const bytes: Uint8Array[] = Array.from({ length: items.length });
      await runWithConcurrency([...items], CONNECTIONS, async (item, index) => {
        const object = await staging.get(item.from);
        if (object === null) throw new Error(`The staged upload ${item.from} is missing.`);
        const body = new Uint8Array(await object.arrayBuffer());
        if (body.length !== item.size) {
          throw new Error(`The staged upload ${item.from} is ${body.length} bytes, not ${item.size}.`);
        }
        await artifacts.put(item.to, body, {
          sha256: item.sha256,
          httpMetadata: { contentType: 'application/octet-stream' },
        });
        bytes[index] = body;
      });
      return bytes;
    },
    async put(items) {
      await runWithConcurrency([...items], CONNECTIONS, async (item) => {
        if ('slice' in item) {
          await storeSlice(artifacts, item.key, item.slice);
          return;
        }
        await artifacts.put(item.key, item.bytes, {
          sha256: item.sha256,
          httpMetadata: { contentType: item.contentType },
        });
      });
    },
    async sizes(keys) {
      const sizes: (number | null)[] = Array.from({ length: keys.length });
      await runWithConcurrency([...keys], CONNECTIONS, async (key, index) => {
        sizes[index] = await blobSize(artifacts, key);
      });
      return sizes;
    },
  };
}

/** The Durable Object namespace of the relays (`BlobRelayObject`), as the Worker sees it. */
export interface BlobRelayNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): BlobRelay;
}

/** The relays of a namespace, by their fixed names. */
export function namespaceRelays(namespace: BlobRelayNamespace): BlobRelay[] {
  return Array.from({ length: RELAY_INSTANCES }, (_, index) => {
    const relay = () => namespace.get(namespace.idFromName(`relay-${index}`));
    return {
      copy: (items) => relay().copy(items),
      put: (items) => relay().put(items),
      sizes: (keys) => relay().sizes(keys),
    };
  });
}

/** The relays as a job uses them: one file or key a call, gathered into batches. */
export interface RelayedStore {
  copy(item: RelayCopy): Promise<Uint8Array>;
  put(item: RelayPut): Promise<void>;
  /** The size of the object stored under `key`; null when there is none. */
  size(key: string): Promise<number | null>;
}

/**
 * Gathers single calls into batches, one batch a runner at a time: a call waits for a free runner, which then takes
 * the calls waiting, oldest first, up to `items` of them and `bytes` together (the oldest always leaves). Nothing
 * waits for a batch to fill. A batch that fails rejects each of its calls.
 */
export function batched<Item, Result>(
  runners: readonly ((items: Item[]) => Promise<readonly Result[]>)[],
  limits: { items: number; bytes?: number; weigh?: (item: Item) => number },
): (item: Item) => Promise<Result> {
  interface Call {
    item: Item;
    resolve: (result: Result) => void;
    reject: (error: unknown) => void;
  }
  let waiting: Call[] = [];
  const busy = runners.map(() => false);
  let scheduled = false;
  const run = async (slot: number, calls: Call[]) => {
    try {
      const results = await runners[slot]!(calls.map((call) => call.item));
      if (results.length !== calls.length) throw new Error('The batch returned another number of results.');
      for (const [index, call] of calls.entries()) call.resolve(results[index]!);
    } catch (error) {
      for (const call of calls) call.reject(error);
    } finally {
      busy[slot] = false;
      pump();
    }
  };
  const pump = () => {
    scheduled = false;
    while (waiting.length > 0) {
      const slot = busy.indexOf(false);
      if (slot < 0) return;
      let count = 0;
      let bytes = 0;
      for (const call of waiting) {
        const weight = limits.weigh?.(call.item) ?? 0;
        if (count > 0 && (count >= limits.items || bytes + weight > (limits.bytes ?? Infinity))) break;
        count += 1;
        bytes += weight;
      }
      const calls = waiting.slice(0, count);
      waiting = waiting.slice(count);
      busy[slot] = true;
      void run(slot, calls);
    }
  };
  return (item) =>
    new Promise((resolve, reject) => {
      waiting.push({ item, resolve, reject });
      // After the caller's turn, so calls made in a row leave together.
      if (!scheduled) {
        scheduled = true;
        queueMicrotask(pump);
      }
    });
}

/** A job's view of `relays`: copies, writes and checks each batched over them. */
export function relayedStore(relays: readonly BlobRelay[]): RelayedStore {
  const copy = batched<RelayCopy, Uint8Array>(
    relays.map((relay) => (items) => relay.copy(items)),
    { items: RELAY_BATCH_ITEMS, bytes: RELAY_BATCH_BYTES, weigh: (item) => item.size },
  );
  const put = batched<RelayPut, undefined>(
    relays.map((relay) => async (items) => {
      await relay.put(items);
      return items.map(() => undefined);
    }),
    { items: RELAY_BATCH_ITEMS, bytes: RELAY_BATCH_BYTES, weigh: (item) => ('slice' in item ? 0 : item.bytes.length) },
  );
  const size = batched<string, number | null>(
    relays.map((relay) => (keys) => relay.sizes(keys)),
    { items: RELAY_BATCH_KEYS },
  );
  return {
    copy,
    put: async (item) => {
      await put(item);
    },
    size,
  };
}
