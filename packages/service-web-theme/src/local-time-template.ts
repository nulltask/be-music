import { html, nothing, type TemplateResult } from 'lit';
import type { LocalTimePrecision } from './local-time-model.ts';

export interface LocalTimeInput {
  /** The instant, as an ISO string or epoch milliseconds. */
  at: string | number;
  /** The time in UTC, saying so: the text without script and the tooltip's second half. */
  fallback: string;
  /** A shorter text without script than `fallback` (`2026-10-13`), which stays the tooltip. */
  text?: string;
  precision: LocalTimePrecision;
  /** A BCP 47 locale for `date` and `datetime`, when it differs from the page's `lang` (`en-GB`). */
  locale?: string;
}

/**
 * A time the browser shows in the viewer's zone. The server text is UTC, so a cached page reads the same everywhere;
 * `<be-music-local-time>` (registered by `defineServiceUI`) draws the local time in its Shadow DOM over it.
 */
export function localTimeTemplate(input: LocalTimeInput): TemplateResult {
  const date = new Date(input.at);
  const dateTime = Number.isFinite(date.getTime()) ? date.toISOString() : String(input.at);
  return html`<be-music-local-time
    datetime=${dateTime}
    utc=${input.fallback}
    precision=${input.precision}
    locale=${input.locale ?? nothing}
    ><time datetime=${dateTime} title=${input.fallback}>${input.text ?? input.fallback}</time></be-music-local-time
  >`;
}
