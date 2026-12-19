// Asks the Registry again what the library holds when the player comes back to the page (docs/registry-spec.md §3.5):
// an "Add to library" in another tab, or a release published since, then shows without a reload of the page.

/** The part of `document` the revalidation watches. */
export interface PageVisibility {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
}

/**
 * Runs `refresh` each time `page` is shown again. A return during a refresh runs one more after it, since what the first
 * read may already be old; further returns meanwhile share that one.
 */
export function revalidateOnReturn(
  page: PageVisibility,
  refresh: () => Promise<void>,
  warn: (error: unknown) => void,
): void {
  let running = false;
  let again = false;
  const run = async (): Promise<void> => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    do {
      again = false;
      await refresh().catch(warn);
    } while (again);
    running = false;
  };
  page.addEventListener('visibilitychange', () => {
    if (page.visibilityState === 'visible') void run();
  });
}
