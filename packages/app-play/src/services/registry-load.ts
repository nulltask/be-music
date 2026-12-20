// Runs a load from the Registry that the player waits for (a play link's release or Course, a Course's missing stages, a
// chart started from a list)
// behind the loading overlay, with its progress and a way to cancel it (docs/player-browser.md, "Be-Music Registry releases").
import { logger } from '@be-music/player-browser';
import {
  applyLoadProgress,
  hideLoadingOverlay,
  offerLoadingCancel,
  showLoadingOverlay,
  type LoadingOverlayElements,
} from '../loading-overlay.ts';
import { readRegistryReleaseFiles, type RegistryReleaseFiles } from './registry-releases.ts';
import { releaseLoadFailure, type RegistryChartMiss, type ReleaseLoadFailure } from './release-load-failure.ts';

const dropLog = logger('drop');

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

/** Reads the releases at `manifestURLs` one by one, with the progress in releases, or in charts for a single one. */
export async function readRegistryReleases(
  manifestURLs: readonly string[],
  { signal, progress }: Pick<RegistryLoad, 'signal' | 'progress'>,
  read: typeof readRegistryReleaseFiles = readRegistryReleaseFiles,
): Promise<RegistryReleaseFiles[]> {
  const releases: RegistryReleaseFiles[] = [];
  const several = manifestURLs.length > 1;
  for (const manifestURL of manifestURLs) {
    if (several) progress(releases.length, manifestURLs.length);
    releases.push(await read(manifestURL, { signal, ...(several ? {} : { onChartRead: progress }) }));
  }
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
