import htmx from 'htmx.org';
import { POLL_ATTRIBUTE } from '../src/pages/in-place.ts';
import { isPageSwap } from './navigation.ts';
import { opensElsewhere } from './submit-target.ts';
import { uploadsPending } from './upload-dock.ts';

/**
 * Wires htmx's in-place updates (src/pages/in-place.ts). `updated` runs after each update, for what the page sets up
 * on load. A morph leaves an open dialog open. It leaves alone what the client draws itself: the elements Lit took over
 * (client/owned.ts) and the upload, whose controls the script moves and listens to (client/upload.ts).
 */
export function mountInPlaceUpdates(updated: (opensDialog: boolean) => void): void {
  htmx.config.morphIgnore = [...htmx.config.morphIgnore, 'open'];
  htmx.config.morphSkip = `${htmx.config.morphSkip}, [data-upload]`;
  // A form sent to another window (a "Try it" button's `formtarget`) opens there the plain way, outside htmx.
  document.addEventListener(
    'submit',
    (event) => {
      const { submitter, target } = event as SubmitEvent;
      if (!(target instanceof HTMLFormElement)) return;
      if (opensElsewhere(submitter?.getAttribute('formtarget') ?? null, target.target)) event.stopPropagation();
    },
    true,
  );
  let sentFrom: HTMLDialogElement | null = null;
  let markedOpen = false;
  document.addEventListener('htmx:before:request', (event) => {
    const source = event.target instanceof Element ? event.target : null;
    // The poll waits while a dialog is open, so the author reads or types without the page moving under them, and
    // while the page runs a bulk upload (one in the dock runs away from this page).
    if (
      source?.hasAttribute(POLL_ATTRIBUTE) &&
      document.querySelector('dialog[open], #main [data-bulk-progress]:not([hidden])') !== null
    ) {
      event.preventDefault();
      return;
    }
    sentFrom = source?.closest('dialog') ?? null;
    markedOpen = document.querySelector('dialog[data-open-on-load]') !== null;
  });
  document.addEventListener('htmx:after:swap', (event) => {
    // A navigation swaps the whole page and sets it up itself (client/navigation.ts).
    if (isPageSwap(event)) return;
    // A form sent from a dialog closes it, unless the answer asks to fix something.
    if (sentFrom?.open && sentFrom.isConnected && sentFrom.querySelector('[data-form-error]') === null)
      sentFrom.close();
    sentFrom = null;
    // A dialog opens on its own only when the update newly asks for it, not again on every poll.
    updated(!markedOpen);
  });
  // An update that fails (the network, a swap error) falls back to loading the page the plain way, unless that would
  // stop an upload: the page then stays as it is until the next update or navigation.
  document.addEventListener('htmx:error', (event) => {
    const { error } = (event as CustomEvent<{ error?: unknown }>).detail;
    if (error instanceof DOMException && error.name === 'AbortError') return;
    if (uploadsPending()) return;
    location.reload();
  });
}
