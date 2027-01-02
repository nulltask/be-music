import { selectionState } from './track-selection.ts';

const boxesOf = (form: HTMLFormElement) => [...form.querySelectorAll<HTMLInputElement>('input[name="transfer"]')];

/** Shows whether all are selected, and turns the buttons off while none is. */
function showSelection(form: HTMLFormElement): void {
  const boxes = boxesOf(form);
  const selected = boxes.filter((box) => box.checked).length;
  const { all, some } = selectionState(selected, boxes.length, boxes.length);
  const selectAll = form.querySelector<HTMLElement>('[data-select-all]')!;
  const box = selectAll.querySelector('input')!;
  selectAll.hidden = false;
  box.checked = all;
  box.indeterminate = some;
  for (const button of form.querySelectorAll<HTMLButtonElement>('[data-transfer-decision]'))
    button.disabled = selected === 0;
}

const ready = new WeakSet<HTMLFormElement>();

/** Sets up the lists of transfers, and brings them up to date with the rows an in-place update brought. */
export function mountTransferSelection(root: Document): void {
  for (const form of root.querySelectorAll<HTMLFormElement>('form[data-transfer-selection]')) {
    showSelection(form);
    if (ready.has(form)) continue;
    ready.add(form);
    form.addEventListener('change', (event) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement)) return;
      if (input.closest('[data-select-all]') !== null) for (const box of boxesOf(form)) box.checked = input.checked;
      showSelection(form);
    });
  }
}
