import { html, nothing, render } from 'lit';
import type { PlayerCopy } from './player-copy.ts';
import { isRetryableFailure, type ReleaseLoadFailure } from './services/release-load-failure.ts';

/** What the release link dialog shows: the release opening again, or why it did not open. */
export type ReleaseLinkDialogState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed'; readonly failure: ReleaseLoadFailure };

export interface ReleaseLinkDialogActions {
  /** Opens the release again. */
  retry(): void;
  /** The player closed the dialog; the select screen stays on the library. */
  closed(): void;
  /** The dialog's words: a release's or a course's. */
  text(): PlayerCopy['releaseLink'];
}

export interface ReleaseLinkDialog {
  /** Draws `state`, opening the dialog when it is not open. */
  show(state: ReleaseLinkDialogState): void;
  /** Closes the dialog without telling `closed` (the release opened). */
  hide(): void;
}

/**
 * The dialog a play link (`?release=`, `?course=`) opens over the select screen when its release or course does not open: why, in the
 * player's language, with Try again (for a failure that may pass) and Close. A course whose stage does not load shows it too.
 */
export function createReleaseLinkDialog(actions: ReleaseLinkDialogActions): ReleaseLinkDialog {
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog library-add-dialog';
  dialog.id = 'release-link';
  dialog.setAttribute('aria-labelledby', 'release-link-heading');
  let state: ReleaseLinkDialogState = { kind: 'loading' };

  const hide = () => {
    if (dialog.open) dialog.close();
    dialog.remove();
  };
  const dismiss = () => {
    hide();
    actions.closed();
  };
  const retry = () => {
    if (state.kind !== 'failed' || !isRetryableFailure(state.failure)) return;
    actions.retry();
  };

  function body() {
    const t = actions.text();
    if (state.kind === 'loading') return html`<p role="status">${t.loading}</p>`;
    const { kind, detail } = state.failure;
    return html`<p role="alert">${t.failures[kind]}</p>
      ${
        detail === undefined
          ? nothing
          : html`<details class="text-muted-foreground text-sm">
              <summary>${t.details}</summary>
              <p class="break-words">${detail}</p>
            </details>`
      }`;
  }

  function draw() {
    const t = actions.text();
    const canRetry = state.kind === 'failed' && isRetryableFailure(state.failure);
    render(
      html`<div>
        <header><h2 id="release-link-heading">${t.heading}</h2></header>
        <section class="grid gap-3">${body()}</section>
        <footer>
          <button class="btn" data-variant="outline" type="button" @click=${dismiss}>${t.close}</button>
          ${canRetry ? html`<button class="btn" type="button" autofocus @click=${retry}>${t.retry}</button>` : nothing}
        </footer>
      </div>`,
      dialog,
    );
  }

  // Keys stay in the dialog, so the select screen behind it does not take them.
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    dismiss();
  });

  return {
    show(next) {
      state = next;
      draw();
      if (!dialog.isConnected) document.body.append(dialog);
      if (!dialog.open) dialog.showModal();
      dialog.querySelector<HTMLButtonElement>('button[autofocus]')?.focus();
    },
    hide,
  };
}
