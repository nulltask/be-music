import { createGamepadMenuInput } from '@be-music/player-browser';
import { render } from 'lit';
import { localized, type TextKey } from './ui/localized.ts';
import type { LoadProgress } from '@be-music/player-browser/collection';
import { playerText } from './player-copy.ts';

/**
 * DOM handles the loading-overlay controller writes into. Subset of {@link PlayAppElements} so callers only need
 * to forward the four overlay-specific elements rather than the whole player element bundle.
 */
export interface LoadingOverlayElements {
  loadingOverlay: HTMLDivElement;
  loadingLabel: HTMLDivElement;
  loadingBarFill: HTMLElement;
  loadingCounter: HTMLDivElement;
  /** The button that cancels the load, shown only while one offers to ({@link offerLoadingCancel}). */
  loadingCancel?: HTMLButtonElement;
}

/**
 * Reveals the centered loading overlay and resets its readout to `label`, a neutral "Loading…" by default. The actual phase / counter
 * text fills in via {@link applyLoadProgress} as events fire from the loaders.
 */
export function showLoadingOverlay(elements: LoadingOverlayElements, label: TextKey = 'loading'): void {
  elements.loadingOverlay.classList.add('visible');
  elements.loadingOverlay.setAttribute('aria-hidden', 'false');
  render(localized(label), elements.loadingLabel);
  render('', elements.loadingCounter);
  // Reset to indeterminate (no inline width) until the first `applyLoadProgress` lands. The CSS animates the bar so
  // the user sees motion even before the first phase event fires.
  elements.loadingBarFill.classList.add('indeterminate');
  elements.loadingBarFill.style.width = '';
}

export function hideLoadingOverlay(elements: LoadingOverlayElements): void {
  elements.loadingOverlay.classList.remove('visible');
  elements.loadingOverlay.setAttribute('aria-hidden', 'true');
}

let withdrawCancel: (() => void) | undefined;

/**
 * Offers to cancel the load the overlay shows, by its button or Escape, or withdraws the offer with `undefined`. While
 * it stands, keys go to the button and not to the screen behind the overlay, unless a dialog is open over it.
 */
export function offerLoadingCancel({ loadingCancel }: LoadingOverlayElements, cancel: (() => void) | undefined): void {
  withdrawCancel?.();
  withdrawCancel = undefined;
  if (loadingCancel === undefined || cancel === undefined) return;
  const keydown = (event: KeyboardEvent): void => {
    if (document.querySelector('dialog[open]') !== null) return;
    event.stopImmediatePropagation();
    if (event.key !== 'Escape') return;
    event.preventDefault();
    cancel();
  };
  loadingCancel.hidden = false;
  loadingCancel.addEventListener('click', cancel);
  window.addEventListener('keydown', keydown, { capture: true });
  loadingCancel.focus();
  const pad = createGamepadMenuInput();
  pad.start((event) => {
    if (
      event.type === 'down' &&
      !event.repeat &&
      event.side === '1P' &&
      (event.button === 'key2' || event.button === 'left') &&
      !document.querySelector('dialog[open]')
    )
      cancel();
  });
  withdrawCancel = () => {
    pad.stop();
    loadingCancel.hidden = true;
    loadingCancel.removeEventListener('click', cancel);
    window.removeEventListener('keydown', keydown, { capture: true });
  };
}

/**
 * Maps a `LoadProgress` event from the player-browser loaders onto the overlay DOM. Phases:
 *
 * - `enumerating` — total is `-1` (we're still walking the drop tree). Show the running file count + the current
 *   path, leave the bar in indeterminate animation mode.
 * - `reading` / `parsing` / `theme` — total is known. Switch the bar to determinate mode and set its width to
 *   `current / total`.
 *
 * Phase prefixes (`Reading files…` etc.) come from the `phaseLabels` map; the per-item label surfaces the underlying
 * filename / sub-task so the user can see which file is the current bottleneck.
 */
export function applyLoadProgress(elements: LoadingOverlayElements, progress: LoadProgress): void {
  const counterFragments: string[] = [];
  if (progress.total > 0) {
    // Determinate phase — set explicit width and pin the counter to "X / N (P%)" so the user can eyeball ETA.
    const ratio = Math.max(0, Math.min(1, progress.current / progress.total));
    elements.loadingBarFill.classList.remove('indeterminate');
    elements.loadingBarFill.style.width = `${(ratio * 100).toFixed(1)}%`;
    counterFragments.push(`${progress.current} / ${progress.total}`);
  } else {
    // Indeterminate (enumeration) — only `current` is meaningful.
    elements.loadingBarFill.classList.add('indeterminate');
    elements.loadingBarFill.style.width = '';
    if (progress.current > 0) {
      counterFragments.push(`${progress.current}`);
    }
  }
  if (progress.label) {
    counterFragments.push(progress.label);
  }
  render(
    localized(() => playerText().phases[progress.phase]),
    elements.loadingLabel,
  );
  render(counterFragments.join(' · '), elements.loadingCounter);
}
