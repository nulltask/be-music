import { actionIcon } from './action-icon.ts';
import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { publisherText } from './publisher-text.ts';
import { pageText } from './text.ts';

/**
 * The dialog on an author list. The browser opens it from the New button. A `wide` dialog leaves room for what it
 * holds, such as the upload's drop zone.
 */
export function registrationDialog(
  locale: Locale,
  input: {
    id: string;
    title: string;
    body: TemplateResult;
    submit?: TemplateResult;
    closeLabel: string;
    wide?: boolean;
  },
): TemplateResult {
  const { id, title, body, submit, closeLabel, wide = false } = input;
  const headingId = `${id}-title`;
  return html`<button
      class="btn w-fit"
      type="button"
      aria-haspopup="dialog"
      command="show-modal"
      commandfor=${id}
      data-dialog-open=${id}
    >
      ${actionIcon('Plus')} ${pageText(locale).createNew}
    </button>
    <dialog class="dialog" id=${id} aria-labelledby=${headingId}>
      <div class=${wide ? 'w-full max-w-2xl overflow-y-auto' : 'max-w-md overflow-y-auto'}>
        <header><h2 id=${headingId}>${title}</h2></header>
        <section>${body}</section>
        <footer>
          <form method="dialog">
            <button class="btn" data-variant="outline">${actionIcon('X')} ${closeLabel}</button>
          </form>
          ${submit ?? nothing}
        </footer>
      </div>
    </dialog>`;
}

/** Submitting the creation form takes the author to the new item's edit page. */
export function createRegistrationDialog(
  locale: Locale,
  input: { id: string; title: string; action: string; fields: TemplateResult },
): TemplateResult {
  const { id, title, action, fields } = input;
  const formId = `${id}-form`;
  return registrationDialog(locale, {
    id,
    title,
    body: html`<form class="grid gap-3" method="post" action=${action} id=${formId}>${fields}</form>`,
    submit: html`<button class="btn" type="submit" form=${formId}>
      ${actionIcon('Plus')} ${pageText(locale).create}
    </button>`,
    closeLabel: publisherText(locale).cancel,
  });
}
