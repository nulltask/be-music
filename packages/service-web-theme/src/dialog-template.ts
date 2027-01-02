import { html, type TemplateResult } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';

const CLOSE_ICON =
  '<svg class="lucide lucide-x" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

/**
 * The close button in a dialog's top corner, which does what its Cancel button does: the browser closes the dialog with
 * no return value. Put it last in the panel, so the dialog's own controls take the focus first; Basecoat places it.
 * `label` is the name of the dialog's Cancel or Close button. `disabled` is for a dialog that cannot be left yet.
 */
export function dialogCloseTemplate(label: string, disabled = false): TemplateResult {
  return html`<form method="dialog" data-dialog-close>
    <button
      class="btn"
      data-variant="ghost"
      data-size="icon"
      aria-label=${label}
      title=${label}
      value=""
      ?disabled=${disabled}
    >
      ${unsafeHTML(CLOSE_ICON)}
    </button>
  </form>`;
}
