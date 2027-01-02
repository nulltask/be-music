import { expect, onTestFinished, test } from 'vite-plus/test';
import { page } from 'vite-plus/test/browser';
import { SERVICE_CSS } from './styles.generated.ts';

/** Opens a dialog whose panel has `className` and a body `bodyHeight` px tall, in a window of the given size. */
async function openDialog(width: number, height: number, bodyHeight: number, className = ''): Promise<DOMRect> {
  const before = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(width, height);
  const style = document.createElement('style');
  style.textContent = SERVICE_CSS;
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog';
  const panel = document.createElement('div');
  panel.className = className;
  const body = document.createElement('section');
  body.style.cssText = `flex: none; height: ${bodyHeight}px`;
  panel.append(body);
  dialog.append(panel);
  document.head.append(style);
  document.body.append(dialog);
  onTestFinished(async () => {
    dialog.remove();
    style.remove();
    await page.viewport(before.width, before.height);
  });
  dialog.showModal();
  await Promise.all(panel.getAnimations().map((animation) => animation.finished));
  return panel.getBoundingClientRect();
}

test.each([375, 639])('a dialog is a sheet on the bottom edge in a window %i px wide', async (width) => {
  // `max-w-md` (448 px) is the panel's width in the centred dialog.
  const panel = await openDialog(width, 800, 200, 'max-w-md');
  expect(panel.left).toBe(0);
  expect(panel.width).toBe(width);
  expect(panel.bottom).toBe(800);
  expect(panel.height).toBeLessThan(300);
});

test('a tall sheet leaves the top of the page in view and scrolls', async () => {
  const panel = await openDialog(375, 800, 2000);
  expect(panel.bottom).toBe(800);
  expect(panel.height).toBeCloseTo(680, 0);
  const element = document.querySelector('dialog > div')!;
  expect(element.scrollHeight).toBeGreaterThan(element.clientHeight);
});

test('a dialog stays centred from 640 px', async () => {
  const panel = await openDialog(640, 800, 200);
  expect(panel.left + panel.width / 2).toBeCloseTo(320, 0);
  expect(panel.top + panel.height / 2).toBeCloseTo(400, 0);
});
