import * as elements from '@be-music/player-ui';
import type { LibraryChart, LibraryEntry } from '@be-music/player-ui';
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test } from 'vite-plus/test';
import * as wrappers from './index.ts';
import { BeMusicChartList, BeMusicReadmeDialog, BeMusicSelectScreen } from './index.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ENTRIES: readonly LibraryEntry[] = [
  { kind: 'chart', chart: { id: 'a', title: 'First' } as LibraryChart },
  { kind: 'chart', chart: { id: 'b', title: 'Second' } as LibraryChart },
];

let root: Root | undefined;

async function render(element: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(element));
  return container;
}

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

test('registers the elements, passes properties and forwards the ref to the upgraded element', async () => {
  const ref = createRef<HTMLElementTagNameMap['be-music-chart-list']>();
  const container = await render(createElement(BeMusicChartList, { ref, entries: ENTRIES, selectedIndex: 1 }));
  const list = container.querySelector('be-music-chart-list')!;
  expect(customElements.get('be-music-chart-list')).toBeDefined();
  expect(ref.current).toBe(list);
  expect(list.entries).toBe(ENTRIES);
  expect(list.selectedIndex).toBe(1);
  await list.updateComplete;
  expect(list.shadowRoot!.querySelectorAll('button')).toHaveLength(2);
});

test('wraps every element the package registers', () => {
  const missing = Object.entries(elements)
    .filter(([, value]) => typeof value === 'function' && customElements.getName(value as CustomElementConstructor))
    .map(([name]) => name.replace(/Element$/, ''))
    .filter((name) => !(name in wrappers));
  expect(missing).toEqual([]);
});

test('opens the README dialog while it has a text, and tells its owner to close it', async () => {
  let closed = 0;
  const dialog = (text: string | undefined) =>
    createElement(BeMusicReadmeDialog, { text, onReadmeClose: () => (closed += 1) });
  const container = await render(dialog('Read me'));
  const readme = container.querySelector('be-music-readme-dialog')!;
  await readme.updateComplete;
  const modal = readme.shadowRoot!.querySelector('dialog')!;
  expect(modal.open).toBe(true);
  modal.dispatchEvent(new Event('cancel', { cancelable: true }));
  expect(closed).toBe(1);
  await act(async () => root!.render(dialog(undefined)));
  await readme.updateComplete;
  expect(modal.open).toBe(false);
});

test('calls the event props with the element’s events', async () => {
  const details: unknown[] = [];
  const container = await render(
    createElement(BeMusicChartList, {
      entries: ENTRIES,
      selectedIndex: 0,
      onSelectionChange: (event) => details.push(event.detail),
    }),
  );
  const list = container.querySelector('be-music-chart-list')!;
  await list.updateComplete;
  list.shadowRoot!.querySelectorAll('button')[1]!.click();
  expect(details).toEqual([{ index: 1 }]);
});

test('keeps the id, class and children it was given', async () => {
  const container = await render(
    createElement(BeMusicSelectScreen, { id: 'select', className: 'screen' }, createElement('p', null, 'child')),
  );
  const screen = container.querySelector('be-music-select-screen')!;
  expect([screen.id, screen.className, screen.textContent]).toEqual(['select', 'screen', 'child']);
});
