import { percentDecoded } from '@be-music/service-web-theme/client';

/**
 * Opens a dialog from the control that names it (`data-dialog-open`), as a modal. Browsers that know the `command`
 * attribute open it themselves; opening an open dialog again is skipped, so both may run. The listener sits on the
 * root, so controls an in-place update brings in open their dialogs too.
 */
export function mountDialogOpeners(root: Document): void {
  root.addEventListener('click', (event) => {
    const opener = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-dialog-open]') : null;
    if (opener === null) return;
    const dialog = document.getElementById(opener.dataset['dialogOpen'] ?? '');
    // A link to a page that holds the dialog (the Studio's New menu) is followed when this page does not.
    if (!(dialog instanceof HTMLDialogElement)) return;
    if (opener instanceof HTMLAnchorElement) event.preventDefault();
    opener.closest<HTMLElement>('[popover]')?.hidePopover();
    for (const frame of dialog.querySelectorAll<HTMLIFrameElement>('iframe[data-src]')) {
      frame.src = frame.dataset['src']!;
      delete frame.dataset['src'];
    }
    if (dialog.open) return;
    showDialog(dialog);
    if (opener.hasAttribute('data-focus-visibility')) {
      dialog.querySelector<HTMLSelectElement>('[data-visibility-control] select')?.focus();
    }
  });
}

/**
 * A frame in a dialog starts over once the dialog closes: an empty copy takes its place until a control opens the dialog
 * again, so what it played stops, and a link handed out on loading is not reused. Before the first opening the browser
 * holds the frame back itself (`loading="lazy"`); it does not while the dialog fades out.
 */
export function mountDialogFrames(root: Document): void {
  root.addEventListener(
    'close',
    (event) => {
      if (!(event.target instanceof HTMLDialogElement)) return;
      for (const frame of event.target.querySelectorAll<HTMLIFrameElement>('iframe[loading="lazy"][src]')) {
        const fresh = frame.cloneNode() as HTMLIFrameElement;
        fresh.dataset['src'] = frame.getAttribute('src')!;
        fresh.removeAttribute('src');
        frame.replaceWith(fresh);
      }
    },
    // `close` does not bubble.
    true,
  );
}

function showDialog(dialog: HTMLDialogElement): void {
  dialog.showModal();
  dialog.querySelector<HTMLElement>('[aria-invalid="true"], input:not([type="hidden"])')?.focus();
}

/**
 * Opens the dialog the page's fragment names (`/studio/packages#new-package-dialog`), which a New menu link
 * followed from another page asks for, and drops the fragment so a reload does not open it again.
 */
export function openDialogOfFragment(root: Document, location: Location, history: History): void {
  const id = percentDecoded(location.hash.slice(1));
  if (id === undefined || id === '') return;
  const dialog = root.getElementById(id);
  if (!(dialog instanceof HTMLDialogElement)) return;
  history.replaceState(history.state, '', location.pathname + location.search);
  if (!dialog.open) showDialog(dialog);
}

/** Opens the dialogs the page marks to show at once (`data-open-on-load`): a step that waits for the author. */
export function openDialogsOnLoad(root: ParentNode): void {
  const dialog = root.querySelector<HTMLDialogElement>('dialog[data-open-on-load]');
  if (dialog === null || dialog.open) return;
  showDialog(dialog);
}
