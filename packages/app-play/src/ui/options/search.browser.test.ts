import { expect, test, vi } from 'vite-plus/test';
import { OptionSearch } from './search.ts';

function setup(command: (text: string) => boolean) {
  const dialog = document.createElement('dialog');
  dialog.innerHTML =
    '<input id="options-search"><div id="options-search-results" hidden></div><div id="options-modal-body"></div>';
  document.body.replaceChildren(dialog);
  const body = dialog.querySelector<HTMLElement>('#options-modal-body')!;
  const field = dialog.querySelector('input')!;
  new OptionSearch(
    dialog,
    body,
    () => '',
    () => 'none',
    command,
  );
  const type = (text: string) => {
    field.value = text;
    field.dispatchEvent(new Event('input'));
  };
  const enter = (isComposing = false) =>
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, isComposing }));
  return { body, field, type, enter };
}

test('Enter hands the text typed to the command, and the search clears once it is taken', () => {
  const command = vi.fn((text: string) => text === 'magic');
  const { body, field, type, enter } = setup(command);
  type('ｍａｇｉｃ ');
  expect(command).not.toHaveBeenCalled();
  expect(body.hidden).toBe(true);
  enter(true);
  expect(command).not.toHaveBeenCalled();
  enter();
  expect(command).toHaveBeenCalledExactlyOnceWith('magic');
  expect(field.value).toBe('');
  expect(body.hidden).toBe(false);

  type('magical');
  enter();
  expect(field.value).toBe('magical');
});
