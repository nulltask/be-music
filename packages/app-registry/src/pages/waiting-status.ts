import { html } from 'lit';

/** A live status with a visual indicator. Its text describes what the Registry is doing. */
export function waitingStatus(message: string, muted = false) {
  return html`<p class=${`flex items-center gap-2 text-sm${muted ? ' text-muted-foreground' : ''}`} role="status">
    <span class="registry-waiting-ring" aria-hidden="true"></span>
    ${message}
  </p>`;
}
