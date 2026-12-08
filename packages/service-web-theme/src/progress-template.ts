import { html, nothing, type TemplateResult } from 'lit';
import { resolveProgress, type ProgressInput } from './progress-model.ts';

/**
 * Basecoat's progress bar (`.progress`): a muted track with a filled span, in place of a native `<progress>`, whose
 * look each browser draws its own way. It is a `progressbar` for assistive technology with the input's numbers.
 */
export function progressTemplate(input: ProgressInput & { className?: string }): TemplateResult {
  const view = resolveProgress(input);
  return html`<div
    class=${`progress${input.className ? ` ${input.className}` : ''}`}
    role="progressbar"
    aria-label=${input.label ?? nothing}
    aria-valuemin="0"
    aria-valuemax=${view.max}
    aria-valuenow=${view.value}
  >
    <span style=${`width:${view.width}`}></span>
  </div>`;
}
