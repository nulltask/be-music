import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { publisherText } from './publisher-text.ts';
import { pageText } from './text.ts';

/** The entry point shared by the four author lists. Its POST takes the author to the new item's edit page. */
export function createRegistrationDialog(
  locale: Locale,
  input: { id: string; title: string; action: string; fields: TemplateResult; lead?: string },
): TemplateResult {
  const t = pageText(locale);
  const { id, title, action, fields, lead } = input;
  const formId = `${id}-form`;
  const headingId = `${id}-title`;
  return html` <button
      class="btn w-fit"
      type="button"
      aria-haspopup="dialog"
      command="show-modal"
      commandfor=${id}
      data-dialog-open=${id}
    >
      ${t.createNew}
    </button>
    <dialog class="dialog" id=${id} aria-labelledby=${headingId}>
      <div class="max-w-md">
        <header>
          <h2 id=${headingId}>${title}</h2>
          ${lead === undefined ? nothing : html`<p>${lead}</p>`}
        </header>
        <section>
          <form class="grid gap-3" method="post" action=${action} id=${formId}>${fields}</form>
        </section>
        <footer>
          <form method="dialog">
            <button class="btn" data-variant="outline">${publisherText(locale).cancel}</button>
          </form>
          <button class="btn" type="submit" form=${formId}>${t.create}</button>
        </footer>
      </div>
    </dialog>`;
}
