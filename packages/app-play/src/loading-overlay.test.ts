import { afterEach, expect, test, vi } from 'vite-plus/test';
import { offerLoadingCancel, type LoadingOverlayElements } from './loading-overlay.ts';

afterEach(() => vi.unstubAllGlobals());

function harness() {
  const window = new EventTarget();
  let dialog: object | null = null;
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', { querySelector: () => dialog });
  const button = Object.assign(new EventTarget(), { hidden: true, focus: vi.fn() });
  const elements = { loadingCancel: button } as unknown as LoadingOverlayElements;
  const behind = vi.fn();
  // A key reaches a listener of the capture phase first; Node's EventTarget has no phases, so the screen's joins later.
  const listenBehind = () => window.addEventListener('keydown', behind);
  const press = (key: string) =>
    window.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key }));
  return { button, elements, behind, listenBehind, press, openDialog: () => (dialog = {}) };
}

test('offers to cancel by the button and by Escape, keeping keys from the screen behind', () => {
  const { button, elements, behind, listenBehind, press } = harness();
  const cancel = vi.fn();
  offerLoadingCancel(elements, cancel);
  listenBehind();
  expect(button.hidden).toBe(false);
  expect(button.focus).toHaveBeenCalled();
  press('Enter');
  expect(cancel).not.toHaveBeenCalled();
  press('Escape');
  button.dispatchEvent(new Event('click'));
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(behind).not.toHaveBeenCalled();

  offerLoadingCancel(elements, undefined);
  expect(button.hidden).toBe(true);
  press('Escape');
  button.dispatchEvent(new Event('click'));
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(behind).toHaveBeenCalledOnce();
});

test('leaves the keys to a dialog open over the overlay', () => {
  const { elements, behind, listenBehind, press, openDialog } = harness();
  const cancel = vi.fn();
  offerLoadingCancel(elements, cancel);
  listenBehind();
  openDialog();
  press('Escape');
  expect(cancel).not.toHaveBeenCalled();
  expect(behind).toHaveBeenCalledOnce();
  offerLoadingCancel(elements, undefined);
});
