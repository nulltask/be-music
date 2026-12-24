import { DeferredDroppedFile } from './dropped-file.ts';
import type { BrowserAssetEntry } from './types.ts';

/**
 * The bytes the page has downloaded for files it reads from a server when a play opens them (a Be-Music Registry
 * release's assets): whoever fetches such a file adds what arrives, and a loader that waits for the files follows the
 * count, so Now Loading moves while a large file is on its way instead of standing still until it is in.
 */
export interface RemoteDownloads {
  /** Every byte added so far. */
  readonly loadedBytes: number;
  /** Counts `bytes` more as downloaded and tells the followers. */
  add(bytes: number): void;
  /** Calls `listener` after each `add`; returns what stops it. */
  subscribe(listener: () => void): () => void;
}

export function createRemoteDownloads(): RemoteDownloads {
  const listeners = new Set<() => void>();
  let loadedBytes = 0;
  return {
    get loadedBytes() {
      return loadedBytes;
    },
    add(bytes) {
      if (!Number.isFinite(bytes) || bytes <= 0) return;
      loadedBytes += bytes;
      for (const listener of Array.from(listeners)) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The page's downloads: the network is shared, so one count serves every reader and loader. */
export const remoteDownloads: RemoteDownloads = createRemoteDownloads();

/** The bytes reading `entries` downloads: the `remoteSize` of each deferred file among them, counted once. */
export function remoteBytesOf(entries: Iterable<BrowserAssetEntry | undefined>): number {
  const seen = new Set<DeferredDroppedFile>();
  let bytes = 0;
  for (const entry of entries) {
    if (!(entry instanceof DeferredDroppedFile) || entry.remoteSize === undefined || seen.has(entry)) continue;
    seen.add(entry);
    bytes += entry.remoteSize;
  }
  return bytes;
}

/** How much of a load's progress the download is, when it downloads anything: the rest is the items done. */
export const REMOTE_LOAD_DOWNLOAD_SHARE = 0.5;

/**
 * A load's progress with its downloads in it. `items` takes the fraction of items done, as the load reported it
 * before; when the load downloads `expectedBytes`, `report` gets that fraction and the fraction of the bytes that have
 * arrived since now, half each, and is called again as bytes arrive. Bytes of other downloads and of a bundle's other
 * files count too, so the byte fraction stops at 1. A load that downloads nothing reports its items as they are.
 * `close` stops following.
 */
export function followRemoteLoad(
  expectedBytes: number,
  report: (fraction: number) => void,
  downloads: RemoteDownloads = remoteDownloads,
): { items(fraction: number): void; close(): void } {
  if (!(expectedBytes > 0)) return { items: report, close: () => undefined };
  const startBytes = downloads.loadedBytes;
  let itemFraction = 0;
  const emit = (): void => {
    const downloaded = Math.min(1, (downloads.loadedBytes - startBytes) / expectedBytes);
    report(REMOTE_LOAD_DOWNLOAD_SHARE * downloaded + (1 - REMOTE_LOAD_DOWNLOAD_SHARE) * itemFraction);
  };
  const unsubscribe = downloads.subscribe(emit);
  return {
    items(fraction) {
      itemFraction = Math.min(1, Math.max(0, fraction));
      emit();
    },
    close: unsubscribe,
  };
}
