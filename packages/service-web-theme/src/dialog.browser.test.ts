import { expect, onTestFinished, test } from 'vite-plus/test';
import { page } from 'vite-plus/test/browser';
import { render } from 'lit';
import { dialogCloseTemplate } from './dialog-template.ts';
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

test.each([375, 900])('the close button stays in the top corner while the body scrolls, %i px wide', async (width) => {
  await openDialog(width, 800, 0);
  const dialog = document.querySelector('dialog')!;
  const panel = dialog.querySelector('div')!;
  panel.replaceChildren();
  const body = document.createElement('p');
  body.style.height = '2000px';
  const section = document.createElement('section');
  section.append(body);
  const header = document.createElement('header');
  header.innerHTML = '<h2>A title</h2>';
  const close = document.createElement('div');
  render(dialogCloseTemplate('Cancel'), close);
  panel.append(header, section, close.querySelector('form')!);
  const button = panel.querySelector('button')!;
  const corner = () => {
    const [edge, at] = [panel.getBoundingClientRect(), button.getBoundingClientRect()];
    return [at.top - edge.top, edge.right - at.right];
  };
  expect(corner()).toEqual([16, 14]);
  section.scrollTop = 500;
  expect(section.scrollTop).toBe(500);
  panel.scrollTop = 500;
  expect(panel.scrollTop).toBe(0);
  expect(corner()).toEqual([16, 14]);
  button.click();
  expect(dialog.open).toBe(false);
  expect(dialog.returnValue).toBe('');
});

test('the body fades at the edges that more of it lies beyond', async () => {
  await openDialog(375, 800, 0);
  const panel = document.querySelector('dialog > div')!;
  const section = panel.querySelector('section')!;
  const body = document.createElement('div');
  section.style.cssText = 'min-height: 0; overflow-y: auto';
  section.append(body);
  const fades = async (height: number, scrollTop = 0) => {
    body.style.height = `${height}px`;
    section.scrollTop = scrollTop;
    // The scroll position reaches the animation with the next frame.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const style = getComputedStyle(section);
    return [style.getPropertyValue('--scroll-fade-start'), style.getPropertyValue('--scroll-fade-end')];
  };
  expect(await fades(100)).toEqual(['0px', '0px']);
  expect(await fades(2000)).toEqual(['0px', '32px']);
  expect(await fades(2000, 500)).toEqual(['32px', '32px']);
  expect(await fades(2000, 5000)).toEqual(['32px', '0px']);
});
