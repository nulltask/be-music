import { render } from 'lit';

/**
 * Renders into an element of the server's page, which Lit owns from then on. The server sends that element empty, so
 * an in-place update (client/in-place.ts) would clear it and break the next render; the mark, htmx's own, keeps the
 * update out of it. Every template drawn into an element the server's page has goes through here.
 */
export function renderOwned(template: unknown, root: HTMLElement): void {
  root.setAttribute('hx-morph-skip', '');
  render(template, root);
}
