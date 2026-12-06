import type { LibraryChart, LibraryEntry } from '@be-music/player-ui';
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test } from 'vite-plus/test';
import { BeMusicChartList, BeMusicSelectScreen } from './index.ts';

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
