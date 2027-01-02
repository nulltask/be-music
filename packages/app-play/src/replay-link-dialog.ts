import { html, nothing, render } from 'lit';
import { describeCourseReplayStage } from './course-flow.ts';
import { playerText } from './player-copy.ts';
import type { CourseReplayLinkState, ReplayLinkState } from './services/replay-link.ts';

type LinkState = ReplayLinkState | CourseReplayLinkState;

export interface ReplayLinkDialogActions<TState extends LinkState> {
  /** Plays the replay. It runs in the button's click, the gesture a browser asks for before it lets a page sound. */
  watch(state: Extract<TState, { kind: 'ready' }>): void;
  /** The player closed the dialog without watching, in `state`. */
  closed(state: TState): void;
}

export interface ReplayLinkDialog<TState extends LinkState> {
  /** Draws `state`, opening the dialog again when the player had closed it. */
  show(state: TState): void;
}

/**
 * The dialog a `?replay=` or `?course-replay=` link opens in `state`: it names the replay's chart or course, and its
 * button starts the replay.
 */
export function createReplayLinkDialog<TState extends LinkState>(
  state: TState,
  actions: ReplayLinkDialogActions<TState>,
): ReplayLinkDialog<TState> {
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog library-add-dialog';
  dialog.id = 'replay-link';
  dialog.setAttribute('aria-labelledby', 'replay-link-heading');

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
    actions.watch(state as Extract<TState, { kind: 'ready' }>);
  };

  function body() {
    const t = playerText().replay.link;
    // The union itself, which narrows by `kind` where the type parameter does not.
    const shown: LinkState = state;
    if (shown.kind === 'loading') {
      const { progress } = shown;
      return html`<p role="status">
        ${progress === undefined ? t.loading : t.loadingReleases(progress.loaded + 1, progress.total)}
      </p>`;
    }
    if (shown.kind === 'failed') return html`<p role="alert">${t.failures[shown.failure]}</p>`;
    if ('course' in shown.replay) {
      return html`<p class="font-semibold break-words">${shown.replay.course.name}</p>
        ${
          'stages' in shown
            ? html`<ul class="min-w-0 text-sm wrap-anywhere">
                  ${shown.stages.map((stage) => html`<li>${describeCourseReplayStage(stage)}</li>`)}
                </ul>
                <p role="status" class="text-muted-foreground text-sm">${t.missingStages}</p>`
            : nothing
        }`;
    }
    const { title, artist } = shown.replay.chart;
    return html`<p class="font-semibold break-words">${title || playerText().replay.untitledChart}</p>
      ${artist ? html`<p class="text-sm break-words">${artist}</p>` : nothing}
      ${
        shown.kind === 'missing'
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
