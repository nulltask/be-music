import { holdControls, showActivity, watchInPlaceUpdates } from '@be-music/service-web-theme/client';
import htmx from 'htmx.org';
import { BREADCRUMBS_ID, IN_PLACE_SWAP, IN_PLACE_TARGET, POLL_ATTRIBUTE } from '../src/pages/in-place.ts';
import { messages } from './messages.ts';
import { forgetRegistration, isRegistrationAction } from './registration.ts';
import { formsOnTheirWay, reloadLoses } from './reload.ts';
import { leavesPage } from './submit-target.ts';

/** The buttons of `form`, also those outside it that name it (`form="…"`), as a dialog's footer does. */
const buttonsOf = (form: HTMLFormElement) =>
  [...form.elements].filter((element) => element instanceof HTMLButtonElement);

/** Shows above the form's fields that it was not sent; takes that away when `notSent` is false. */
function showNotSent(form: HTMLFormElement, notSent: boolean): void {
  form.querySelector(':scope > [data-not-sent]')?.remove();
  if (!notSent) return;
  const alert = document.createElement('div');
  alert.dataset.notSent = '';
  alert.className = 'alert';
  alert.dataset.variant = 'destructive';
  alert.setAttribute('role', 'alert');
  const text = document.createElement('section');
  text.textContent = messages().notSent;
  alert.append(text);
  form.prepend(alert);
  // The button may sit in a dialog's footer, below the fields. Nearest would leave the alert against the dialog's edge.
  alert.scrollIntoView({ block: 'center' });
}

/** Loads the page the plain way, unless that would lose what the author did: the page then stays as it is. */
function loadPlainly(): void {
  if (!reloadLoses()) location.reload();
}

/**
 * Wires htmx's in-place updates (src/pages/in-place.ts). `updated` runs after each update, for what the page sets up
 * on load. A morph leaves an open dialog open. It leaves alone what the client draws itself: the elements Lit took over
 * (client/owned.ts) and the upload, whose controls the script moves and listens to (client/upload.ts).
 */
export function mountInPlaceUpdates(updated: (opensDialog: boolean) => void): void {
  htmx.config.morphIgnore = [...htmx.config.morphIgnore, 'open'];
  htmx.config.morphSkip = `${htmx.config.morphSkip}, [data-upload]`;
  // A form sent to another window (a "Try it" button's `formtarget`) opens there the plain way, outside htmx, as does a page
  // that a button opens with what the form selects (`formmethod="get"`).
  document.addEventListener(
    'submit',
    (event) => {
      const { submitter, target } = event as SubmitEvent;
      if (!(target instanceof HTMLFormElement)) return;
      if (leavesPage(submitter, target.target)) event.stopPropagation();
    },
    true,
  );
  // An update of the page's body brings the breadcrumb trail above it along; htmx takes over the title itself.
  document.addEventListener('htmx:config:request', (event) => {
    const { ctx } = (event as CustomEvent<{ ctx: { select?: string | null; selectOOB?: string | null } }>).detail;
    if (ctx.select === IN_PLACE_TARGET) ctx.selectOOB ??= `#${BREADCRUMBS_ID}:${IN_PLACE_SWAP}`;
  });
  watchInPlaceUpdates(document, ({ source, wholePage }) => {
    // Back and Forward swap the whole page, and the navigation sets it up itself (client/navigation.ts).
    if (wholePage) return { failed: loadPlainly, finished: showActivity() };
    // A dialog opens on its own only when the update newly asks for it, not again on every poll.
    const markedOpen = document.querySelector('dialog[data-open-on-load]') !== null;
    if (source instanceof HTMLFormElement) {
      const dialog = source.closest('dialog');
      showNotSent(source, false);
      formsOnTheirWay.add(source);
      const release = holdControls(buttonsOf(source));
      const hide = showActivity();
      return {
        finished() {
          formsOnTheirWay.delete(source);
          release();
          hide();
        },
        updated() {
          const refused = dialog?.isConnected === true && dialog.querySelector('[data-form-error]') !== null;
          // The server holds a registration it took.
          if (!refused && isRegistrationAction(new URL(source.action, location.origin).pathname))
            forgetRegistration(source);
          // A form sent from a dialog closes it, unless the answer asks to fix something.
          if (dialog?.open && dialog.isConnected && !refused) dialog.close();
          updated(!markedOpen);
        },
        // The form stays as it was filled in: loading the page again would lose that.
        failed: () => showNotSent(source, true),
      };
    }
    // The poll waits while a dialog is open, so the author reads or types without the page moving under them, and
    // while the page runs a bulk upload (one in the dock runs away from this page).
    if (
      source?.hasAttribute(POLL_ATTRIBUTE) &&
      document.querySelector('dialog[open], #main [data-bulk-progress]:not([hidden])') !== null
    )
      return false;
    return {
      updated: () => updated(!markedOpen),
      // The next poll asks again after a server that failed or a lost connection. Any other failure may be the end of
      // the session, whose sign-in only a page load can follow.
      failed({ status }) {
        if (status === undefined && navigator.onLine) loadPlainly();
      },
    };
  });
}
