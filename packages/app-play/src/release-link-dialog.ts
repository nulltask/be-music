import { controlDialog } from './ui/dialog-gamepad.ts';
import { html, nothing, render } from 'lit';
import type { PlayerCopy } from './player-copy.ts';
import { isRetryableFailure, type ReleaseLoadFailure } from './services/release-load-failure.ts';

export interface ReleaseLinkDialogActions {
  /** Opens the release again; Try again is not offered without it. */
  readonly retry?: (() => void) | undefined;
  /** The player closed the dialog; the select screen stays on the library. */
  closed(): void;
  /** The dialog's words: a release's, a course's or a chart's. */
  text(): PlayerCopy['releaseLink'];
}

export interface ReleaseLinkDialog {
  /** Tells why it did not open, opening the dialog when it is not open. */
  show(failure: ReleaseLoadFailure): void;
  /** Closes the dialog without telling `closed` (the release is opened again). */
  hide(): void;
}

/**
 * The dialog a play link (`?release=`, `?course=`) opens over the select screen when its release or course does not open: why, in the
 * player's language, with Try again (for a failure that may pass) and Close. A course whose stage, or a chart that, does not load as it
 * starts shows it too ({@link showLoadFailure}).
 */
export function createReleaseLinkDialog(actions: ReleaseLinkDialogActions): ReleaseLinkDialog {
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog library-add-dialog';
  dialog.id = 'release-link';
  dialog.setAttribute('aria-labelledby', 'release-link-heading');
  let failure: ReleaseLoadFailure = { kind: 'other' };

  const hide = () => {
    if (dialog.open) dialog.close();
    dialog.remove();
  };
  const dismiss = () => {
    hide();
    actions.closed();
  };
  const retry = () => {
    if (isRetryableFailure(failure)) actions.retry?.();
  };

  function body() {
    const t = actions.text();
    const { kind, detail } = failure;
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
    const canRetry = actions.retry !== undefined && isRetryableFailure(failure);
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
      failure = next;
      draw();
      if (!dialog.isConnected) document.body.append(dialog);
      if (!dialog.open) {
        dialog.showModal();
        controlDialog(dialog, () => (actions.retry && isRetryableFailure(failure) ? retry() : dismiss()), dismiss);
      }
      dialog.querySelector<HTMLButtonElement>('button[autofocus]')?.focus();
    },
    hide,
  };
}

/** Tells why something the player started did not load. Try again closes the dialog first, out of the way of the load. */
export function showLoadFailure(
  failure: ReleaseLoadFailure,
  {
    retry,
    closed,
    text,
  }: { retry?: (() => void) | undefined; closed?: () => void } & Pick<ReleaseLinkDialogActions, 'text'>,
): void {
  const dialog = createReleaseLinkDialog({
    retry:
      retry &&
      (() => {
        dialog.hide();
        retry();
      }),
    closed: () => closed?.(),
    text,
  });
  dialog.show(failure);
}
