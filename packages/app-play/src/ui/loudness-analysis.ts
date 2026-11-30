import { html, render } from 'lit';
import type { PlayLoudnessStatus } from '@be-music/player-browser/host';
import { playerText } from '../player-copy.ts';
import { localized } from './localized.ts';

// The card a play shows while its loudness analysis runs (Options → Audio → Loudness normalization): what it waits for,
// with no progress to report, and a button that plays at once without it.

/**
 * Shows the card for `status` in `#loudness-overlay`: while `analyzing`, with `skip` behind its button; anything else
 * hides it.
 */
export function showLoudnessAnalysis(status: PlayLoudnessStatus, skip: () => void): void {
  const overlay = document.querySelector<HTMLElement>('#loudness-overlay');
  if (overlay === null) return;
  const visible = status === 'analyzing';
  overlay.classList.toggle('visible', visible);
  overlay.setAttribute('aria-hidden', visible ? 'false' : 'true');
  render(visible ? template(skip) : html``, overlay);
}

/** Hides the card. */
export function hideLoudnessAnalysis(): void {
  showLoudnessAnalysis('fallback', () => undefined);
}

function template(skip: () => void) {
  return html`
    <div class="card loading-card gap-3 px-6" role="status" aria-live="polite">
      <div class="loading-label">${localized(() => playerText().loudness.analyzing)}</div>
      <div class="progress loading-bar"><span class="loading-bar-fill indeterminate"></span></div>
      <button
        type="button"
        class="btn"
        data-variant="outline"
        @click=${(event: Event) => {
          (event.currentTarget as HTMLButtonElement).blur();
          skip();
        }}
      >
        ${localized(() => playerText().loudness.skip)}
      </button>
    </div>
  `;
}
