import * as elements from '@be-music/player-ui';
import type { LibraryChart, LibraryEntry } from '@be-music/player-ui';
import { createApp, h, nextTick, ref, type App } from 'vue';
import { afterEach, expect, test } from 'vite-plus/test';
import * as wrappers from './index.ts';
import {
  BeMusicChartList,
  BeMusicPreviewStart,
  BeMusicReadmeDialog,
  BeMusicSelectScreen,
  type BeMusicVueElementRef,
} from './index.ts';

const ENTRIES: readonly LibraryEntry[] = [
  { kind: 'chart', chart: { id: 'a', title: 'First' } as LibraryChart },
  { kind: 'chart', chart: { id: 'b', title: 'Second' } as LibraryChart },
];

let app: App | undefined;

function mount(render: () => ReturnType<typeof h>): HTMLElement {
  const container = document.createElement('div');
  document.body.append(container);
  app = createApp({ render });
  app.mount(container);
  return container;
}

afterEach(() => {
  app?.unmount();
  app = undefined;
  document.body.replaceChildren();
});

test('registers the elements and passes props as DOM properties that follow later changes', async () => {
  const selected = ref(1);
  const container = mount(() => h(BeMusicChartList, { entries: ENTRIES, selectedIndex: selected.value }));
  const list = container.querySelector('be-music-chart-list')!;
  expect(customElements.get('be-music-chart-list')).toBeDefined();
  expect(list.entries).toBe(ENTRIES);
  expect(list.selectedIndex).toBe(1);
  selected.value = 0;
  await nextTick();
  expect(list.selectedIndex).toBe(0);
  await list.updateComplete;
  expect(list.shadowRoot!.querySelectorAll('button')).toHaveLength(2);
});

test('leaves an element its defaults where a prop is not set', () => {
  for (const [name, wrapper] of Object.entries(wrappers)) {
    const element = mount(() => h(wrapper)).firstElementChild!;
    const bare = document.createElement(element.tagName);
    for (const key of Object.keys((wrapper as unknown as { props: object }).props))
      expect(Reflect.get(element, key), `${name} ${key}`).toEqual(Reflect.get(bare, key));
    app!.unmount();
  }
});

test('gives an element its default back once a prop is no longer set', async () => {
  const mode = ref<'replay' | undefined>('replay');
  const container = mount(() => h(BeMusicPreviewStart, { mode: mode.value }));
  const start = container.querySelector('be-music-preview-start')!;
  expect(start.mode).toBe('replay');
  mode.value = undefined;
  await nextTick();
  expect(start.mode).toBe('play');
});

test('wraps every element the package registers', () => {
  const missing = Object.entries(elements)
    .filter(([, value]) => typeof value === 'function' && customElements.getName(value as CustomElementConstructor))
    .map(([name]) => name.replace(/Element$/, ''))
    .filter((name) => !(name in wrappers));
  expect(missing).toEqual([]);
});

test('opens the README dialog while it has a text, and tells its owner to close it', async () => {
  const text = ref<string | undefined>('Read me');
  const container = mount(() =>
    h(BeMusicReadmeDialog, { text: text.value, onReadmeClose: () => (text.value = undefined) }),
  );
  const readme = container.querySelector('be-music-readme-dialog')!;
  await readme.updateComplete;
  const modal = readme.shadowRoot!.querySelector('dialog')!;
  expect(modal.open).toBe(true);
  modal.dispatchEvent(new Event('cancel', { cancelable: true }));
  await nextTick();
  await readme.updateComplete;
  expect([readme.text, modal.open]).toEqual([undefined, false]);
});

test('emits each element event with its detail', async () => {
  const details: unknown[] = [];
  const container = mount(() =>
    h(BeMusicChartList, {
      entries: ENTRIES,
      selectedIndex: 0,
      onSelectionChange: (detail: unknown) => details.push(detail),
    }),
  );
  const list = container.querySelector('be-music-chart-list')!;
  await list.updateComplete;
  list.shadowRoot!.querySelectorAll('button')[1]!.click();
  expect(details).toEqual([{ index: 1 }]);
});

test('exposes the element and its search focus, and passes attributes and slots through', async () => {
  const screen = ref<BeMusicVueElementRef>();
  const container = mount(() => h(BeMusicSelectScreen, { ref: screen, id: 'select' }, () => h('p', 'child')));
  const element = container.querySelector('be-music-select-screen')!;
  expect(screen.value!.element).toBe(element);
  expect([element.id, element.textContent]).toEqual(['select', 'child']);
  let focused = false;
  (element as unknown as { focusSearch(): void }).focusSearch = () => {
    focused = true;
  };
  screen.value!.focusSearch();
  expect(focused).toBe(true);
});
