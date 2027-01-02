import { html, type TemplateResult } from 'lit';

const PRODUCT = 'Be-Music ';

/**
 * A service's name in its header, on one line. On a phone, where the bell, the account and the menus leave no room for
 * all of it, only the service's own word shows; screen readers still get the whole name.
 */
export function brandNameTemplate(name: string): TemplateResult {
  return name.startsWith(PRODUCT)
    ? html`<span class="max-[430px]:sr-only">${PRODUCT}</span>${name.slice(PRODUCT.length)}`
    : html`${name}`;
}
