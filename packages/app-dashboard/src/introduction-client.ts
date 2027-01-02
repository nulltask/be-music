// The top page's script: moves between the enlarged screenshots of one service, with the buttons beside them and with
// the arrow keys. Opening and closing them needs no script (introduction.ts).

import { watchPageLoads } from '@be-music/service-web-theme/client';

watchPageLoads();

type Direction = 'previous' | 'next';

const stepButton = (enlarged: Element, direction: Direction) =>
  enlarged.querySelector<HTMLButtonElement>(`[data-enlarged-step="${direction}"]`);

/** Closes `from` and opens the screenshot beside it. `focusStep` keeps the focus on the button of that direction. */
function step(from: HTMLElement, direction: Direction, focusStep: boolean): void {
  const id = stepButton(from, direction)?.dataset.enlargedTarget;
  const target = id === undefined ? null : document.getElementById(id);
  if (target === null) return;
  // Closed first: opened from inside `from`, the target would be nested in it and leave it open underneath.
  from.hidePopover();
  // A popover gives the focus back to what had it when it opened, so start from the target's own thumbnail.
  document.querySelector<HTMLElement>(`[popovertarget="${target.id}"]`)?.focus({ preventScroll: true });
  target.showPopover();
  if (focusStep) stepButton(target, direction)?.focus();
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-enlarged-step]')) {
  button.hidden = false;
  button.addEventListener('click', () => {
    const enlarged = button.closest<HTMLElement>('[data-enlarged]');
    if (enlarged !== null) step(enlarged, button.dataset.enlargedStep as Direction, true);
  });
}

document.addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  const enlarged = document.querySelector<HTMLElement>('[data-enlarged]:popover-open');
  if (enlarged === null) return;
  event.preventDefault();
  step(enlarged, event.key === 'ArrowLeft' ? 'previous' : 'next', false);
});
