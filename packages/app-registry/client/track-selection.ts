import { messages } from './messages.ts';
import { followsInPlace } from './navigation-path.ts';

/** How the controls of a selection stand when `selected` of `selectable` tracks are, and one change takes `limit`. */
export function selectionState(selected: number, selectable: number, limit: number) {
  return {
    all: selectable > 0 && selected === selectable,
    some: selected > 0 && selected < selectable,
    overLimit: selected > limit,
  };
}

const boxesOf = (form: HTMLFormElement) => [...form.querySelectorAll<HTMLInputElement>('input[name="release"]')];

/** Shows how many tracks are selected, and refuses more than one change takes. */
function showSelection(form: HTMLFormElement): void {
  const boxes = boxesOf(form);
  const selected = boxes.filter((box) => box.checked).length;
  const { all, some, overLimit } = selectionState(selected, boxes.length, Number(form.dataset.trackSelection));
  const selectAll = form.querySelector<HTMLElement>('[data-select-all]');
  const box = selectAll?.querySelector('input');
  if (selectAll && box) {
    selectAll.hidden = false;
    box.checked = all;
    box.indeterminate = some;
  }
  form.querySelector('[data-selected-count]')!.textContent = messages().selectedTracks(selected);
  form.querySelector<HTMLElement>('[data-selection-limit]')!.hidden = !overLimit;
  for (const action of form.querySelectorAll<HTMLButtonElement>('[data-selection-action]')) action.disabled = overLimit;
}

/** The last outcome each form showed; an attribute would not outlive an in-place update. */
const seen = new WeakMap<HTMLFormElement, string>();

/**
 * Clears the selection once a change is done, where the outcome is a new one. What changed comes back unchecked on its
 * own, but a track that had the chosen visibility already is the same checkbox as before. Those that failed stay.
 */
function clearDone(form: HTMLFormElement): void {
  const outcome = form.querySelector<HTMLElement>('[data-visibility-outcome]');
  const at = outcome?.dataset.visibilityOutcome;
  if (outcome === null || at === undefined || at === seen.get(form)) return;
  seen.set(form, at);
  const failed = new Set(outcome.dataset.failed?.split(' '));
  for (const box of boxesOf(form)) if (!failed.has(box.value)) box.checked = false;
}

/**
 * While any track is selected, a click anywhere on a row selects or clears its track instead of opening a page. A row
 * without a checkbox does nothing then, so a stray click does not lose the selection. A click for a new tab, and Enter
 * on a link (a click of `detail` 0), still open the page.
 */
function toggleRow(form: HTMLFormElement, event: MouseEvent): void {
  if (event.detail === 0 || !followsInPlace(event) || !(event.target instanceof Element)) return;
  const row = event.target.closest('[data-compact-list] > li');
  // The checkbox and the label around it work on their own.
  if (row === null || event.target.closest('label') !== null) return;
  if (!boxesOf(form).some((box) => box.checked)) return;
  event.preventDefault();
  row.querySelector<HTMLInputElement>('input[name="release"]')?.click();
}

const ready = new WeakSet<HTMLFormElement>();

/** Sets up the track list's selection, and brings it up to date with the rows an in-place update brought. */
export function mountTrackSelection(root: Document): void {
  const form = root.querySelector<HTMLFormElement>('form[data-track-selection]');
  if (form === null) return;
  clearDone(form);
  showSelection(form);
  if (ready.has(form)) return;
  ready.add(form);
  form.addEventListener('change', (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    if (input.closest('[data-select-all]') !== null) for (const box of boxesOf(form)) box.checked = input.checked;
    showSelection(form);
  });
  form.addEventListener('click', (event) => toggleRow(form, event));
  // Enter on a checkbox would send the form, and lose the selection.
  form.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault();
  });
  // The button that clears the selection hides with the bar around it, so the focus goes back to the list.
  form.addEventListener('reset', (event) => {
    event.preventDefault();
    for (const box of boxesOf(form)) box.checked = false;
    showSelection(form);
    form.querySelector<HTMLElement>('[data-select-all] input')?.focus({ preventScroll: true });
  });
  // An in-place update would leave the menu of visibilities open.
  form.addEventListener('submit', () => form.querySelector<HTMLElement>('[popover]')?.hidePopover());
}
