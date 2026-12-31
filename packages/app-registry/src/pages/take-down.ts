import { actionIcon } from './action-icon.ts';
import type { PageText } from './text.ts';
import { WAITING_RING_CLASS } from './waiting-status.ts';
import { html, nothing } from '@be-music/service-web-theme/server';

/** The words of one take-down control: the button that opens it, what taking down does, and the confirmation. */
export interface TakeDownText {
  open: string;
  warning: string;
  confirm: string;
  submit: string;
}

/** The form field a take-down must carry; {@link confirmTakeDown} refuses a form without it. */
export const TAKE_DOWN_CONFIRMATION = 'confirm';

/**
 * A take-down behind a second step: the button opens a warning and a required checkbox, and only then the destructive
 * button sends the form. It works without scripts, since the page's content security policy blocks inline ones.
 */
export function takeDownControl(action: string, text: TakeDownText, hidden: Readonly<Record<string, string>> = {}) {
  return html`<details class="grid gap-3" data-take-down>
    <summary class="btn w-fit list-none [&::-webkit-details-marker]:hidden" data-variant="outline">
      ${actionIcon('CircleOff')} ${text.open}
    </summary>
    <form class="mt-3 grid max-w-prose gap-3" method="post" action=${action}>
      ${Object.entries(hidden).map(([name, value]) => html`<input type="hidden" name=${name} value=${value} />`)}
      <div class="alert" data-variant="destructive" role="note"><section>${text.warning}</section></div>
      <label class="label gap-2 text-sm font-normal"
        ><input class="input" type="checkbox" name=${TAKE_DOWN_CONFIRMATION} value="yes" required />
        ${text.confirm}</label
      >
      <div>
        <button class="btn" data-variant="destructive" type="submit">${actionIcon('CircleOff')} ${text.submit}</button>
      </div>
    </form>
  </details>`;
}

/** A release and an unpublished draft have mutually exclusive actions on the registration page. */
export function registrationConfirmation(
  t: PageText,
  input: { action: string; title: string } & (
    | { kind: 'release'; releaseId: string; revision: number; settingsId?: string }
    | { kind: 'draft'; update: boolean }
  ),
) {
  const words = input.kind === 'draft' ? t.deleteDraft : t.publish.takeDown;
  const icon = actionIcon(input.kind === 'draft' ? 'Trash2' : 'CircleOff');
  const id = input.kind === 'draft' ? 'delete-draft-dialog' : 'take-down-dialog';
  const hint =
    input.kind === 'draft' && input.update ? html`<p class="text-sm font-medium">${t.deleteDraft.update}</p>` : nothing;
  return html`${
      input.kind === 'draft'
        ? html`<div class="grid gap-2 text-sm">
            <p>${words.lead}</p>
            ${hint}
          </div>`
        : html`<div class="grid gap-2 text-sm" data-take-down>
            <p>${words.lead}</p>
            ${
              input.settingsId
                ? html`<p class="font-medium">
                    ${t.publish.takeDown.temporary}
                    <button
                      class="cursor-pointer underline underline-offset-4"
                      type="button"
                      aria-haspopup="dialog"
                      command="show-modal"
                      commandfor=${input.settingsId}
                      data-dialog-open=${input.settingsId}
                      data-focus-visibility
                    >
                      ${t.publish.takeDown.visibility}
                    </button>
                  </p>`
                : nothing
            }
          </div> `
    }
    <button
      class="btn w-fit border-destructive! text-destructive! hover:bg-destructive/10!"
      data-variant="outline"
      type="button"
      aria-haspopup="dialog"
      command="show-modal"
      commandfor=${id}
      data-dialog-open=${id}
    >
      ${icon} ${words.open}
    </button>
    <dialog
      class="dialog"
      id=${id}
      aria-labelledby="confirmation-title"
      aria-describedby="confirmation-track confirmation-warning"
    >
      <div class="max-h-[calc(100dvh-2rem)] overflow-y-auto max-sm:p-4!">
        <header><h2 id="confirmation-title">${words.title}</h2></header>
        <section class="grid min-w-0 gap-4">
          <div id="confirmation-track" class="grid min-w-0 gap-1">
            <p class="font-medium break-all">${input.title}</p>
            ${input.kind === 'release' ? html`<p class="text-muted-foreground text-sm">${t.publish.revision(input.revision)}</p>` : hint}
          </div>
          <p id="confirmation-warning" class="text-destructive flex items-start gap-2 text-sm">
            <span class="shrink-0">${actionIcon('TriangleAlert')}</span>${words.warning}
          </p>
          <form method="dialog" id="dismiss-confirmation" hidden></form>
          <form method="post" action=${input.action} data-destructive-form class="grid gap-5">
            ${input.kind === 'release' ? html`<input type="hidden" name="releaseId" value=${input.releaseId} />` : nothing}
            <label class="flex cursor-pointer items-start gap-2 text-sm"
              ><input
                class="input mt-0.5 shrink-0"
                type="checkbox"
                name=${TAKE_DOWN_CONFIRMATION}
                value="yes"
                required
                autocomplete="off"
              />${words.confirm}</label
            >
            <div class="flex flex-wrap justify-end gap-2">
              <button class="btn" data-variant="outline" form="dismiss-confirmation" type="submit">
                ${words.cancel}
              </button>
              <button class="btn group/submit" data-variant="destructive" type="submit" disabled data-confirm-action>
                <span class="inline-flex items-center gap-2 group-aria-busy/submit:hidden"
                  >${icon} ${words.submit}</span
                >
                <span class="hidden items-center gap-2 group-aria-busy/submit:inline-flex"
                  ><span class=${WAITING_RING_CLASS} aria-hidden="true"></span>${words.busy}</span
                >
              </button>
            </div>
          </form>
        </section>
      </div>
    </dialog>`;
}
