import { html, nothing, render } from 'lit';
import { playerText } from './player-copy.ts';
import type { ReplayLinkState } from './services/replay-link.ts';

export interface ReplayLinkDialogActions {
  /** Plays the replay. It runs in the button's click, the gesture a browser asks for before it lets a page sound. */
  watch(state: Extract<ReplayLinkState, { kind: 'ready' }>): void;
  /** The player closed the dialog without watching, in `state`. */
  closed(state: ReplayLinkState): void;
}

export interface ReplayLinkDialog {
  /** Draws `state`, opening the dialog again when the player had closed it. */
  show(state: ReplayLinkState): void;
}

/** The dialog a `?replay=` link opens: it names the replay's chart, and its button starts the replay. */
export function createReplayLinkDialog(actions: ReplayLinkDialogActions): ReplayLinkDialog {
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog library-add-dialog';
  dialog.id = 'replay-link';
  dialog.setAttribute('aria-labelledby', 'replay-link-heading');
  let state: ReplayLinkState = { kind: 'loading' };

  const hide = () => {
    dialog.close();
    dialog.remove();
  };
  const dismiss = () => {
    hide();
    actions.closed(state);
  };
  const watch = () => {
    if (state.kind !== 'ready') return;
    hide();
    actions.watch(state);
  };

  function body() {
    const t = playerText().replay.link;
    if (state.kind === 'loading') return html`<p role="status">${t.loading}</p>`;
    if (state.kind === 'failed') return html`<p role="alert">${t.failures[state.failure]}</p>`;
    const { title, artist } = state.replay.chart;
    return html`<p class="font-semibold break-words">${title || playerText().replay.untitledChart}</p>
      ${artist ? html`<p class="text-sm break-words">${artist}</p>` : nothing}
      ${
        state.kind === 'missing'
          ? html`<p role="status" class="text-muted-foreground text-sm">${t.missing}</p>`
          : nothing
      }`;
  }

  function draw() {
    const t = playerText().replay.link;
    render(
      html`<div>
        <header><h2 id="replay-link-heading">${t.heading}</h2></header>
        <section class="grid gap-3">${body()}</section>
        <footer>
          <button class="btn" data-variant="outline" type="button" @click=${dismiss}>${t.close}</button>
          ${
            state.kind === 'ready'
              ? html`<button class="btn" type="button" autofocus @click=${watch}>${t.watch}</button>`
              : nothing
          }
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
      if (state.kind === 'ready') dialog.querySelector<HTMLButtonElement>('button[autofocus]')?.focus();
    },
  };
}
