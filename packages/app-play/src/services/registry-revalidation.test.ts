import { expect, test, vi } from 'vite-plus/test';
import { revalidateOnReturn } from './registry-revalidation.ts';

function fakePage() {
  const target = new EventTarget();
  const page = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (type: string, listener: () => void) => target.addEventListener(type, listener),
  };
  const show = (state: DocumentVisibilityState) => {
    page.visibilityState = state;
    target.dispatchEvent(new Event('visibilitychange'));
  };
  return { page, show };
}

const settled = () => new Promise((resolve) => setTimeout(resolve));

test('refreshes when the page is shown again, not when it is hidden', async () => {
  const { page, show } = fakePage();
  const refresh = vi.fn(async () => {});
  revalidateOnReturn(page, refresh, () => {});
  expect(refresh).not.toHaveBeenCalled();
  show('hidden');
  expect(refresh).not.toHaveBeenCalled();
  show('visible');
  await settled();
  show('hidden');
  show('visible');
  expect(refresh).toHaveBeenCalledTimes(2);
});

test('runs one more refresh for the returns during one, and goes on after a failure', async () => {
  const { page, show } = fakePage();
  const warn = vi.fn();
  let finish!: (error?: Error) => void;
  const refresh = vi.fn(
    () =>
      new Promise<void>((resolve, reject) => {
        finish = (error) => (error === undefined ? resolve() : reject(error));
      }),
  );
  revalidateOnReturn(page, refresh, warn);
  show('visible');
  show('visible');
  show('visible');
  expect(refresh).toHaveBeenCalledTimes(1);
  finish(new Error('offline'));
  await settled();
  expect(warn).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(2);
  finish();
  await settled();
  expect(refresh).toHaveBeenCalledTimes(2);
});
