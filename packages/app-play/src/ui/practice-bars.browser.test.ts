import { parseBMS } from '@be-music/chart-parser';
import { DEFAULT_PLAY_OPTIONS } from '@be-music/player-scene-model';
import { expect, onTestFinished, test, vi } from 'vite-plus/test';
import { page } from 'vite-plus/test/browser';
import { makeChart } from '../../../player-scene-model/src/test-support/library.ts';
import { setPlayerLang } from '../player-copy.ts';
import '../styles.css';
import { PracticeBarsMemory } from './practice-bars-model.ts';
import { PracticeBarsDialog, type PracticeBarsDialogDeps } from './practice-bars.ts';

/**
 * The browser tests read the stylesheets without Tailwind, so Basecoat's `@apply` rules do nothing: this is the frame
 * they give the dialog's content, in a layer as theirs is, so that `styles.css` overrides it as on the page.
 */
const DIALOG_FRAME = `@layer base {
  * { box-sizing: border-box; margin: 0; padding: 0; border: 0; }
  .dialog > * {
    position: fixed; top: 50%; left: 50%; translate: -50% -50%;
    display: flex; flex-direction: column; gap: 1.5rem; padding: 1.5rem;
    font: 14px/1.5 sans-serif;
  }
}`;

/** Opens the picker on a 7 KEY chart of 12 bars, once its score is laid out and the dialog has stopped moving. */
async function openPicker() {
  setPlayerLang('en');
  const frame = document.createElement('style');
  frame.textContent = DIALOG_FRAME;
  document.head.append(frame);
  onTestFinished(() => frame.remove());
  const picker = new PracticeBarsDialog({
    audio: {
      preview: { prepareWindows: vi.fn(), playWindow: vi.fn() },
      stopOwned: vi.fn(),
    } as unknown as PracticeBarsDialogDeps['audio'],
    memory: new PracticeBarsMemory(),
    playOptions: () => DEFAULT_PLAY_OPTIONS,
    ruleset: () => 'lr2',
    showAllOptions: () => false,
    setPlayOptions: vi.fn(),
    tempo: () => ({ enabled: false, percent: 0, pitchMode: 'pitch', stretchAlgorithm: 'wsola' }),
    setTempo: vi.fn(),
  });
  const measures = Array.from({ length: 12 }, (_, index) => `#${String(index + 1).padStart(3, '0')}11:01`);
  const chart = parseBMS(['#BPM 150', '#WAV01 a.wav', ...measures, '#00119:01'].join('\n'));
  const answer = picker.open(makeChart('practice', 'Local', { chart }), undefined);
  const dialog = document.querySelector<HTMLDialogElement>('.practice-bars-dialog')!;
  onTestFinished(() => dialog.remove());
  await expect
    .poll(() => dialog.querySelector('be-music-chart-score')?.shadowRoot?.querySelector('[data-bar]'))
    .toBeTruthy();
  await Promise.all(dialog.getAnimations({ subtree: true }).map((animation) => animation.finished));
  return { answer, dialog };
}

test.each([
  ['a laptop', 1280, 720],
  ['a narrow window', 740, 800],
  ['a phone', 375, 812],
  ['a phone on its side', 812, 375],
])('keeps every bar and the buttons in reach on %s', async (_name, width, height) => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(width, height);
  onTestFinished(() => page.viewport(before.width, before.height));
  const { answer, dialog } = await openPicker();

  // The score keeps its whole height, so its lowest bars are not cut off.
  const frame = dialog.querySelector('.practice-bars-score')!;
  expect(frame.scrollHeight).toBe(frame.clientHeight);

  // The buttons show from the start, and a bar the keyboard moves to is not under them.
  const start = dialog.querySelector<HTMLButtonElement>('[data-dialog-shortcut="primary"]')!;
  const inWindow = (element: Element) => {
    const box = element.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= window.innerHeight;
  };
  expect(inWindow(start)).toBe(true);
  const root = dialog.querySelector('be-music-chart-score')!.shadowRoot!;
  for (const index of [3, 0]) {
    const bar = root.querySelector<SVGElement>(`[data-bar="${index}"]`)!;
    bar.focus();
    const box = bar.getBoundingClientRect();
    expect(root.elementFromPoint(box.left + box.width / 2, box.bottom - 2)).toBe(bar);
    expect(root.elementFromPoint(box.left + box.width / 2, box.top + 2)).toBe(bar);
  }

  // The last setting scrolls clear of the buttons too.
  const last = [...dialog.querySelectorAll('.practice-bars-settings input')].at(-1)!;
  last.scrollIntoView({ block: 'nearest' });
  const buttons = dialog.querySelector('.practice-bars-buttons')!;
  expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(buttons.getBoundingClientRect().top);

  expect(inWindow(start)).toBe(true);
  start.click();
  expect(await answer).toBe(true);
});
