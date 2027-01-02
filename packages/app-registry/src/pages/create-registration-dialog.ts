import { actionIcon } from './action-icon.ts';
import type { Locale } from '@be-music/service-web-theme';
import { dialogCloseTemplate, html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { publisherText } from './publisher-text.ts';
import { pageText } from './text.ts';

export interface DialogOpener {
  icon: 'Plus' | 'Upload';
  label: string;
  variant?: 'outline';
}

/** A button that opens the dialog `id`. */
export const dialogOpener = (id: string, opener: DialogOpener): TemplateResult =>
  html`<button
    class="btn w-fit"
    data-variant=${opener.variant ?? nothing}
    type="button"
    aria-haspopup="dialog"
    command="show-modal"
    commandfor=${id}
    data-dialog-open=${id}
  >
    ${actionIcon(opener.icon)} ${opener.label}
  </button>`;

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
    /** The button that opens it; “New” when left out, and none for a dialog opened from elsewhere on the page. */
    opener?: DialogOpener | null;
  },
): TemplateResult {
  const { id, title, body, submit, closeLabel, wide = false } = input;
  const opener =
    input.opener === undefined ? { icon: 'Plus' as const, label: pageText(locale).createNew } : input.opener;
  const headingId = `${id}-title`;
  return html`${opener === null ? nothing : dialogOpener(id, opener)}
    <dialog class="dialog" id=${id} aria-labelledby=${headingId} ?data-wide=${wide}>
      <div
        class=${wide ? 'h-[min(47rem,calc(100dvh-2rem))] w-full max-w-2xl overflow-hidden gap-3! max-sm:p-4!' : 'max-w-md overflow-y-auto'}
      >
        <header class=${wide ? 'flex-row! items-center justify-between gap-2' : nothing}>
          <h2 id=${headingId}>
            ${wide ? html`<span data-static-title>${title}</span><span data-progress-title></span>` : title}
          </h2>
          ${
            wide
              ? html`<form method="dialog">
                  <button
                    class="btn"
                    data-variant="ghost"
                    data-size="icon"
                    aria-label=${closeLabel}
                    title=${closeLabel}
                  >
                    ${actionIcon('X')}
                  </button>
                </form>`
              : nothing
          }
        </header>
        <section class=${wide ? 'min-h-0 overflow-y-auto' : nothing}>${body}</section>
        ${
          wide && !submit
            ? nothing
            : html`<footer>
                ${
                  wide
                    ? nothing
                    : html`<form method="dialog">
                        <button class="btn" data-variant="outline">${actionIcon('X')} ${closeLabel}</button>
                      </form>`
                }
                ${submit ?? nothing}
              </footer>`
        }
        ${wide ? nothing : dialogCloseTemplate(closeLabel)}
      </div>
    </dialog>`;
}

/** Submitting the creation form takes the author to the new item's edit page. */
export function createRegistrationDialog(
  locale: Locale,
  input: {
    id: string;
    title: string;
    action: string;
    fields: TemplateResult;
    /** As in `registrationDialog`. */
    opener?: DialogOpener | null;
  },
): TemplateResult {
  const { id, title, action, fields, opener } = input;
  const formId = `${id}-form`;
  return registrationDialog(locale, {
    id,
    title,
    ...(opener === undefined ? {} : { opener }),
    body: html`<form class="grid gap-3" method="post" action=${action} id=${formId}>${fields}</form>`,
    submit: html`<button class="btn" type="submit" form=${formId}>
      ${actionIcon('Plus')} ${pageText(locale).create}
    </button>`,
    closeLabel: publisherText(locale).cancel,
  });
}
