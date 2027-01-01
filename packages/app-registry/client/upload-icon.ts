import { html } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';

export const uploadIcon = (svg: string) =>
  html`<span class="inline-flex [&>svg]:size-4" aria-hidden="true">${unsafeHTML(svg)}</span>`;
