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
