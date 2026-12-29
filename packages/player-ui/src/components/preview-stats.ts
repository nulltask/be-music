import { html, nothing, type TemplateResult } from 'lit';

/**
 * A preview row's stats on a line of their own (`.stats`). Each stat is a `span` that carries the dot after it, so a
 * line that wraps between two of them never starts with a dot.
 */
export function renderPreviewStats(stats: readonly string[]): TemplateResult | typeof nothing {
  if (stats.length === 0) return nothing;
  return html`<span class="stats"
    >${stats.map((stat, index) => html`<span>${stat}${index < stats.length - 1 ? ' ·' : ''}</span> `)}</span
  >`;
}
