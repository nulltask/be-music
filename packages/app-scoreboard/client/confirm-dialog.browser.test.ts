import { afterEach, expect, test } from 'vite-plus/test';
import { userEvent } from 'vite-plus/test/browser';
import { confirmAction } from './confirm-dialog.ts';

const QUESTION = {
  title: 'Delete this event?',
  description: 'Its ranking goes with it.',
  cancel: 'Cancel',
  confirm: 'Delete',
};

afterEach(() => {
  document.body.replaceChildren();
});

/** The open dialog and its button labelled `label`. */
function opened(label: string) {
  const dialog = document.querySelector<HTMLDialogElement>('dialog.dialog:modal')!;
  const button = [...dialog.querySelectorAll('button')].find((entry) => entry.textContent?.trim() === label)!;
  return { dialog, button };
}

test('answers yes only for the confirm button, and takes its dialog away', async () => {
  const answer = confirmAction(QUESTION);
  const { dialog, button } = opened('Delete');
  expect(dialog.querySelector('h2')!.textContent).toBe('Delete this event?');
  expect(document.getElementById(dialog.getAttribute('aria-describedby')!)!.textContent).toBe(QUESTION.description);
  button.click();
  expect(await answer).toBe(true);
  expect(dialog.isConnected).toBe(false);
});

test('answers no for the cancel button, which has the focus first, the close button and Escape', async () => {
  const cancelled = confirmAction(QUESTION);
  const { button } = opened('Cancel');
  expect(document.activeElement).toBe(button);
  button.click();
  expect(await cancelled).toBe(false);

  const closed = confirmAction(QUESTION);
  document.querySelector<HTMLButtonElement>('[data-dialog-close] button')!.click();
  expect(await closed).toBe(false);

  const escaped = confirmAction(QUESTION);
  await userEvent.keyboard('{Escape}');
  expect(await escaped).toBe(false);
});

test('names no description when the question has none', async () => {
  const answer = confirmAction({ title: 'Delete all?', cancel: 'Cancel', confirm: 'Delete' });
  const { dialog, button } = opened('Cancel');
  expect(dialog.hasAttribute('aria-describedby')).toBe(false);
  expect(dialog.querySelector('p')).toBeNull();
  button.click();
  await answer;
});
