import { html, render } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { Check, Copy } from 'lucide-static';
import { COPIED_MS, copyEmbedCode, mountCopyButtons } from './copy.ts';

// A fresh element mounts on navigation too. The read-only code remains usable without JavaScript.
class EmbedCopy extends HTMLElement {
  connectedCallback() {
    const field =
      this.closest('[data-catalog-row]')?.querySelector('input') ?? this.parentElement?.querySelector('textarea');
    if (!field) return;
    const draw = (state: 'ready' | 'pending' | 'copied' | 'failed') => {
      const copied = state === 'copied';
      render(
        html`<button
            type="button"
            class="btn"
            data-variant="outline"
            ?disabled=${state === 'pending' || copied}
            @click=${copy}
          >
            <span aria-hidden="true" class="inline-flex [&>svg]:size-4">${unsafeHTML(copied ? Check : Copy)}</span>
            ${copied ? this.dataset.copied : this.dataset.label}
          </button>
          <span role="status" class=${state === 'failed' ? 'text-muted-foreground text-sm' : 'sr-only'}>
            ${state === 'failed' ? this.dataset.failed : copied ? this.dataset.copied : ''}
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
