import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../env.ts';
import { relayOver, type BlobRelay, type RelayCopy, type RelayPut } from './relay.ts';

/**
 * A relay of R2 calls (`src/storage/relay.ts`): a job's batch of reads, writes or checks, worked through with this
 * invocation's own connections to R2. It keeps no state; the buckets are the Worker's.
 */
export class BlobRelayObject extends DurableObject<Env> implements BlobRelay {
  private relay(): BlobRelay {
    const { STAGING, ARTIFACTS } = this.env;
    if (STAGING === undefined || ARTIFACTS === undefined) throw new Error('Storage is not configured.');
    return relayOver(STAGING, ARTIFACTS);
  }

  copy(items: readonly RelayCopy[]): Promise<Uint8Array[]> {
    return this.relay().copy(items);
  }

  put(items: readonly RelayPut[]): Promise<void> {
    return this.relay().put(items);
  }

  sizes(keys: readonly string[]): Promise<(number | null)[]> {
    return this.relay().sizes(keys);
  }
}
