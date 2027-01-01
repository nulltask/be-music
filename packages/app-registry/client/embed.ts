import { html, nothing } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { Check, Copy, TriangleAlert } from 'lucide-static';
import { COPIED_MS, copyEmbedCode, mountCopyButtons } from './copy.ts';
import { renderOwned } from './owned.ts';

// A fresh element mounts on navigation too. The read-only code remains usable without JavaScript.
class EmbedCopy extends HTMLElement {
  connectedCallback() {
    const share = this.closest('[data-share-row]');
    const field =
      (share ?? this.closest('[data-catalog-row]'))?.querySelector('input') ??
      this.parentElement?.querySelector('textarea');
    if (!field) return;
    const draw = (state: 'ready' | 'pending' | 'copied' | 'failed') => {
      const copied = state === 'copied';
      const label = copied ? this.dataset.copied : this.dataset.label;
      const feedback = state === 'failed' ? this.dataset.failed : copied ? this.dataset.copied : '';
      renderOwned(
        html`<button
            type="button"
            class="btn"
            data-variant="outline"
            aria-label=${(copied ? undefined : this.dataset.name) ?? nothing}
            ?disabled=${state === 'pending' || copied}
            @click=${copy}
          >
            <span aria-hidden="true" class="inline-flex [&>svg]:size-4">${unsafeHTML(copied ? Check : Copy)}</span>
            ${
              // A share link's button keeps its width, and so its field does, when it says the link was copied.
              share
                ? html`<span class="grid [&>*]:col-start-1 [&>*]:row-start-1"
                    ><span class=${copied ? 'invisible' : ''}>${this.dataset.label}</span
                    ><span class=${copied ? '' : 'invisible'}>${this.dataset.copied}</span></span
                  >`
                : label
            }
          </button>
          <span
            role="status"
            class=${share && state === 'failed' ? 'col-span-full row-start-2 flex items-start gap-1 text-xs' : state === 'failed' ? 'text-muted-foreground text-sm' : 'sr-only'}
          >
            ${share && state === 'failed' ? html`<span aria-hidden="true" class="text-destructive shrink-0 [&>svg]:size-4">${unsafeHTML(TriangleAlert)}</span>` : nothing}
            ${feedback}
          </span>`,
        this,
      );
    };
    const copy = async () => {
      draw('pending');
      if (!(await copyEmbedCode(field, (value) => navigator.clipboard.writeText(value)))) {
        draw('failed');
        return;
      }
      draw('copied');
      setTimeout(() => draw('ready'), COPIED_MS);
    };
    draw('ready');
  }
}
customElements.define('registry-embed-copy', EmbedCopy);

// Both public track pages and the signed-in client load this module.
mountCopyButtons(document);

document.addEventListener('click', (event) => {
  if (event.target instanceof HTMLInputElement && event.target.matches('[data-share-row] input[readonly]'))
    event.target.select();
});
