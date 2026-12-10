/**
 * Opens a dialog from the control that names it (`data-dialog-open`), as a modal. Browsers that know the `command`
 * attribute open it themselves; opening an open dialog again is skipped, so both may run.
 */
export function mountDialogOpeners(root: ParentNode): void {
  for (const opener of root.querySelectorAll<HTMLElement>('[data-dialog-open]')) {
    opener.addEventListener('click', () => {
      const dialog = document.getElementById(opener.dataset['dialogOpen'] ?? '');
      if (!(dialog instanceof HTMLDialogElement) || dialog.open) return;
      dialog.showModal();
      dialog.querySelector<HTMLElement>('input:not([type="hidden"])')?.focus();
    });
  }
}

/** Opens the dialogs the page marks to show at once (`data-open-on-load`): a step that waits for the author. */
export function openDialogsOnLoad(root: ParentNode): void {
  const dialog = root.querySelector<HTMLDialogElement>('dialog[data-open-on-load]');
  if (dialog === null || dialog.open) return;
  dialog.showModal();
  dialog.querySelector<HTMLElement>('[aria-invalid="true"], input:not([type="hidden"])')?.focus();
}
