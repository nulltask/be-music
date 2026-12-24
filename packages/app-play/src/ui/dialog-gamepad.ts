import { createGamepadMenuInput } from '@be-music/player-browser';

/** Use the same lane buttons as select. Starting a new sampler ignores the press that opened the dialog. */
export function controlDialog(
  dialog: HTMLDialogElement,
  confirm: () => void,
  back: () => void,
  input = createGamepadMenuInput(),
): void {
  dialog.addEventListener('close', () => input.stop(), { once: true });
  input.start((event) => {
    if (
      !dialog.open ||
      !dialog.contains(document.activeElement) ||
      event.type !== 'down' ||
      event.repeat ||
      event.side !== '1P'
    )
      return;
    if (event.button === 'key2' || event.button === 'left') back();
    else if (event.button === 'key1' || event.button === 'right') confirm();
  });
}
