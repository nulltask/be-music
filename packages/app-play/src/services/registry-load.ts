// Runs a load from the Registry that the player waits for (a play link's release or Course, a Course's missing stages, a
// chart started from a list)
// behind the loading overlay, with its progress and a way to cancel it (docs/player-browser.md, "Be-Music Registry releases").
import { logger } from '@be-music/player-browser';
import type { LibraryChart } from '@be-music/player-scene-model';
import type { CatalogEntry } from '@be-music/registry-schema';
import { runWithConcurrency } from '@be-music/shared-utils/core';
import {
  applyLoadProgress,
  hideLoadingOverlay,
  offerLoadingCancel,
  showLoadingOverlay,
  type LoadingOverlayElements,
} from '../loading-overlay.ts';
import { libraryChartFingerprint } from './library-chart-fingerprint.ts';
import {
  readRegistryReleaseFiles,
  releaseFingerprintMismatches,
  type RegistryReleaseFiles,
  type RegistryReleaseReadOptions,
} from './registry-releases.ts';
import { releaseLoadFailure, type RegistryChartMiss, type ReleaseLoadFailure } from './release-load-failure.ts';

const dropLog = logger('drop');

/** How many releases are read at once. Each reads its charts at once in turn. */
const RELEASES_AT_ONCE = 4;

/** What the work of {@link runRegistryLoad} reads with. */
export interface RegistryLoad {
  /** Aborted when the player cancels. */
  readonly signal: AbortSignal;
  /** Shows how much is read. */
  progress: (current: number, total: number) => void;
  /**
   * Called once everything is read, before anything is changed: throws when the player cancelled, and takes the cancel
   * button away, so a cancelled load leaves nothing behind.
   */
  commit: () => void;
  /** The chart a play link opens its release on ({@link RegistryReleaseReadOptions.opening}). */
  readonly opening?: RegistryReleaseReadOptions['opening'];
}

export interface RegistryLoadDeps {
  /** What is loaded, as the status line names it: `Release`, `Course`, `Chart`. */
  readonly what: string;
  readonly elements: LoadingOverlayElements;
  readonly setStatus: (text: string) => void;
}

/**
 * Runs `work` behind the loading overlay and returns what it does, or why it failed. `undefined` when the player
 * cancelled it: at once, whatever `work` still waits for.
 */
export async function runRegistryLoad<T>(
  { what, elements, setStatus }: RegistryLoadDeps,
  work: (load: RegistryLoad) => Promise<T>,
): Promise<T | ReleaseLoadFailure | undefined> {
  const controller = new AbortController();
  const { signal } = controller;
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  showLoadingOverlay(elements);
  offerLoadingCancel(elements, () => controller.abort());
  const load: RegistryLoad = {
    signal,
    progress: (current, total) => {
      if (!signal.aborted) applyLoadProgress(elements, { phase: 'reading', current, total });
    },
    commit: () => {
      signal.throwIfAborted();
      offerLoadingCancel(elements, undefined);
    },
  };
  try {
    return await Promise.race([work(load), aborted]);
  } catch (error) {
    if (signal.aborted) {
      setStatus(`${what} load cancelled`);
      return undefined;
    }
    const failure = releaseLoadFailure(error);
    dropLog.error(`Registry ${what.toLowerCase()} load failed`, error);
    setStatus(`${what} load failed: ${failure.detail}`);
    return failure;
  } finally {
    offerLoadingCancel(elements, undefined);
    hideLoadingOverlay(elements);
  }
}

/** How long a play link waits for the library to be listed before it opens without it. */
export const LIBRARY_WAIT_MS = 10_000;

/**
 * Waits for `listed`, the library being read, and `skins`, the skin in use, before a play link opens: a chart in the
 * library opens on its own row, and the screen with the player's skin. What cannot be read, or takes longer than
 * `waitMs`, does not keep the link from opening.
 */
export async function waitForLibrary(
  listed: Promise<unknown>,
  skins: Promise<void>,
  waitMs = LIBRARY_WAIT_MS,
): Promise<true> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise((resolve) => (timer = setTimeout(resolve, waitMs)));
  await Promise.race([Promise.allSettled([listed, skins]), waited]);
  clearTimeout(timer);
  return true;
}

/** Logs what a `release` was read without, and what its manifest was warned of. */
export function logReleaseRead({ skipped, warnings }: RegistryReleaseFiles): void {
  for (const { path, reason } of skipped) dropLog.warn(`Registry release: skipped ${path}: ${reason}`);
  for (const warning of warnings) dropLog.info(`Registry release: ${warning}`);
}

/** Logs the charts of a loaded `release` that this player reads otherwise than the publisher's did: they still play. */
export function logFingerprintMismatches(release: RegistryReleaseFiles, charts: readonly LibraryChart[]): void {
  const loaded = charts.map((chart) => ({ chartPath: chart.chartPath, fingerprint: libraryChartFingerprint(chart) }));
  for (const { chartPath, actual, expected } of releaseFingerprintMismatches(release.chartFingerprints, loaded)) {
    dropLog.warn(
      `Registry release: ${chartPath} reads as ${actual ?? 'no fingerprint'}, the manifest says ${expected}`,
    );
  }
}

/**
 * Reads the releases at `manifestURLs`, a few at once, with the progress in releases, or in charts for a single one. One
 * that cannot be read stops the others.
 */
export async function readRegistryReleases(
  manifestURLs: readonly string[],
  { signal, progress, opening }: Pick<RegistryLoad, 'signal' | 'progress' | 'opening'>,
  read: typeof readRegistryReleaseFiles = readRegistryReleaseFiles,
): Promise<RegistryReleaseFiles[]> {
  const [only, ...others] = manifestURLs;
  if (only === undefined) return [];
  if (others.length === 0)
    return [await read(only, { signal, onChartRead: progress, ...(opening === undefined ? {} : { opening }) })];
  const failed = new AbortController();
  const stop = AbortSignal.any([signal, failed.signal]);
  const releases = manifestURLs.map((): RegistryReleaseFiles | undefined => undefined);
  let done = 0;
  progress(done, manifestURLs.length);
  try {
    await runWithConcurrency(
      manifestURLs,
      RELEASES_AT_ONCE,
      async (manifestURL, index) => {
        releases[index] = await read(manifestURL, { signal: stop });
        progress(++done, manifestURLs.length);
      },
      { signal: stop },
    );
  } catch (error) {
    failed.abort();
    throw error;
  }
  return releases.filter((release) => release !== undefined);
}

/** A release the library lists and has yet to read. */
export interface UnreadRelease extends Pick<RegistryReleaseReadOptions, 'expectedRelease'> {
  /** What the library knows it by. Of several with one key, the first that can be read is. */
  readonly key: string;
  readonly manifestURL: string;
}

/** The entries of catalogs without their charts, whose releases tell them, but for those in `read` (`issuer:releaseId`). */
export function unreadCatalogReleases(
  listed: ReadonlyArray<{ readonly issuer: string; readonly entry: CatalogEntry }>,
  read: ReadonlySet<string>,
): UnreadRelease[] {
  return listed.flatMap(({ issuer, entry: { charts, releaseId, manifestURL, manifestDigest } }) => {
    const key = `${issuer}:${releaseId}`;
    if (charts !== undefined || read.has(key)) return [];
    return [{ key, manifestURL, expectedRelease: { issuer, releaseId, manifestDigest } }];
  });
}

/** Reads `unread`, a few at once, and gives the releases by key. One that cannot be read is told to `warn` and left out. */
export async function readListedReleases(
  unread: readonly UnreadRelease[],
  { signal, warn }: { readonly signal: AbortSignal; readonly warn: (message: string, error: unknown) => void },
  read: typeof readRegistryReleaseFiles = readRegistryReleaseFiles,
): Promise<ReadonlyMap<string, RegistryReleaseFiles>> {
  const places = new Map<string, UnreadRelease[]>();
  for (const release of unread) places.set(release.key, [...(places.get(release.key) ?? []), release]);
  const releases = new Map<string, RegistryReleaseFiles>();
  await runWithConcurrency([...places], RELEASES_AT_ONCE, async ([key, listed]) => {
    for (const { manifestURL, expectedRelease } of listed) {
      try {
        releases.set(key, await read(manifestURL, { signal, ...(expectedRelease ? { expectedRelease } : {}) }));
        return;
      } catch (error) {
        signal.throwIfAborted();
        warn(`Library: ${key} could not be read`, error);
      }
    }
  });
  return releases;
}

/**
 * Reads a listed chart as it starts: with `run` ({@link runRegistryLoad}) where the player waits for it and can cancel
 * it, or with nothing shown. Returns why it was not read, if so.
 */
export async function loadStartedChart(
  read: (signal?: AbortSignal) => Promise<void>,
  run?: (work: (load: RegistryLoad) => Promise<true>) => Promise<true | ReleaseLoadFailure | undefined>,
): Promise<RegistryChartMiss | undefined> {
  if (run === undefined) return read().then(() => undefined, releaseLoadFailure);
  const loaded = await run(async ({ signal }) => {
    await read(signal);
    return true;
  });
  return loaded === true ? undefined : (loaded ?? 'cancelled');
}
