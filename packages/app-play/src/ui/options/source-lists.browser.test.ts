import { nothing, render } from 'lit';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { BEMUSE_SERVER_URLS_STORAGE_KEY, readStoredBemuseServerURLs } from '../../bemuse-server.ts';
import { COURSE_TABLE_URLS_STORAGE_KEY, readStoredCourseTableURLs } from '../../course-table-import.ts';
import { EXTERNAL_SOURCES_STORAGE_KEY, readStoredExternalSources } from '../../services/external-sources.ts';
import { mountBemuseServerManager } from './bemuse-servers.ts';
import { mountCourseTableManager } from './course-tables.ts';
import { mountExternalSourceManager } from './external-sources.ts';
import { flushSharedStores } from '../../shared-store.ts';

// The player open in two tabs: the panel drew its list, and another tab stored a longer one since.

const url = (name: string) => `https://${name}.example.org/index.json`;
const [KEPT, GONE, ELSEWHERE] = [url('kept'), url('gone'), url('elsewhere')];
const source = (name: string) => ({ url: name, kind: 'catalog' });

const lists = {
  'Bemuse servers': {
    key: BEMUSE_SERVER_URLS_STORAGE_KEY,
    stored: (urls: string[]): unknown[] => urls,
    read: () => readStoredBemuseServerURLs(localStorage),
    mount: (root: HTMLElement) =>
      mountBemuseServerManager(root, {
        library: { loadBemuseServers: vi.fn(async () => {}) },
        setStatus: vi.fn(),
        saveSettings: vi.fn(),
      }),
  },
  'difficulty tables': {
    key: COURSE_TABLE_URLS_STORAGE_KEY,
    stored: (urls: string[]): unknown[] => urls,
    read: () => readStoredCourseTableURLs(localStorage),
    mount: (root: HTMLElement) =>
      mountCourseTableManager(root, {
        localOnly: false,
        library: {
          importCourseTables: vi.fn(),
          removeCourseTable: vi.fn(),
          courseTableLabel: vi.fn(),
          onCourseTablesChange: vi.fn(),
        },
        setStatus: vi.fn(),
        saveSettings: vi.fn(),
      }),
  },
  'external sources': {
    key: EXTERNAL_SOURCES_STORAGE_KEY,
    stored: (urls: string[]): unknown[] => urls.map(source),
    read: () => readStoredExternalSources(localStorage).map((item) => item.url),
    mount: (root: HTMLElement) =>
      mountExternalSourceManager(root, {
        library: {
          loadBemuseServers: vi.fn(async () => {}),
          previewUpdates: vi.fn(),
          refreshRegistryLibrary: vi.fn(async () => {}),
          tableCharts: { playableOnly: false, setPlayableOnly: vi.fn() },
          explore: { visible: true, levelRange: undefined, needsRefresh: false },
        } as unknown as Parameters<typeof mountExternalSourceManager>[1]['library'],
        setStatus: vi.fn(),
        saveSettings: vi.fn(),
        openLibraryAdd: vi.fn(),
      }),
  },
};

let root: HTMLElement;
beforeEach(() => {
  root = document.createElement('div');
  document.body.append(root);
});
afterEach(() => {
  render(nothing, root);
  root.remove();
  localStorage.clear();
});

const listed = () => [...root.querySelectorAll('li > span')].map((label) => label.getAttribute('title'));

test.each(Object.entries(lists))('%s: removing one keeps what another tab added', (_name, list) => {
  localStorage.setItem(list.key, JSON.stringify(list.stored([KEPT, GONE])));
  list.mount(root);
  expect(listed()).toEqual([KEPT, GONE]);
  localStorage.setItem(list.key, JSON.stringify(list.stored([KEPT, GONE, ELSEWHERE])));
  root.querySelectorAll<HTMLButtonElement>('li button')[1]!.click();
  // It is stored on this tab's turn, or as the page goes.
  flushSharedStores();
  expect(list.read()).toEqual([KEPT, ELSEWHERE]);
  expect(listed()).toEqual([KEPT, ELSEWHERE]);
});

test.each(Object.entries(lists))('%s: the panel shows what another tab stored', (_name, list) => {
  localStorage.setItem(list.key, JSON.stringify(list.stored([KEPT])));
  list.mount(root);
  localStorage.setItem(list.key, JSON.stringify(list.stored([KEPT, ELSEWHERE])));
  window.dispatchEvent(new StorageEvent('storage', { key: 'be-music.unrelated' }));
  expect(listed()).toEqual([KEPT]);
  window.dispatchEvent(new StorageEvent('storage', { key: list.key }));
  expect(listed()).toEqual([KEPT, ELSEWHERE]);
});
