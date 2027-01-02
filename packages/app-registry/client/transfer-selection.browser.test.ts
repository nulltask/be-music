import { expect, test } from 'vite-plus/test';
import { mountTransferSelection } from './transfer-selection.ts';

// The markup of `transfersBody` in src/pages/transfer-pages.ts.
test('selects every offer at once, and answers only while one is selected', () => {
  document.body.innerHTML = `<form data-transfer-selection>
    <label data-select-all hidden><input type="checkbox"></label>
    <input type="checkbox" name="transfer" value="a"><input type="checkbox" name="transfer" value="b">
    <button name="answer" value="accept" data-transfer-decision>Accept</button>
  </form>`;
  mountTransferSelection(document);
  mountTransferSelection(document);
  const all = document.querySelector<HTMLInputElement>('[data-select-all] input')!;
  const [a, b] = document.querySelectorAll<HTMLInputElement>('[name=transfer]');
  const button = document.querySelector('button')!;
  expect(all.parentElement!.hidden).toBe(false);
  expect(button.disabled).toBe(true);

  a!.click();
  expect([button.disabled, all.checked, all.indeterminate]).toEqual([false, false, true]);
  all.click();
  expect([a!.checked, b!.checked, all.checked, all.indeterminate]).toEqual([true, true, true, false]);
  all.click();
  expect([a!.checked, b!.checked, button.disabled]).toEqual([false, false, true]);
});
