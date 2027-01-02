import { nothing, render } from 'lit';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import { bemuseServerList } from '../../bemuse-server.ts';
import { mountBemuseServerManager } from './bemuse-servers.ts';
import { mountExternalSourceManager } from './external-sources.ts';

const KEPT = 'https://kept.example.org/index.json';
const OTHER = 'https://other.example.org/index.json';
const ADDED = 'https://added.example.org/index.json';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

test('a Bemuse server added through the Catalogs field survives an edit of the Bemuse servers list', async () => {
  bemuseServerList.change(() => [KEPT, OTHER]);
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ songs: [] })));
  // Both panels are built with the dialog, once (`buildLibraryFolder`).
  const servers = document.createElement('div');
  const sources = document.createElement('div');
  document.body.append(servers, sources);
  try {
    mountBemuseServerManager(servers, {
      library: { loadBemuseServers: vi.fn(async () => {}) },
      setStatus: vi.fn(),
      saveSettings: vi.fn(),
    });
    mountExternalSourceManager(sources, {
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
    });
    const input = sources.querySelector<HTMLInputElement>('input[type=url]')!;
    input.value = ADDED;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    sources.querySelector<HTMLFormElement>('form')!.requestSubmit();
    await vi.waitFor(() => expect(bemuseServerList.current()).toContain(ADDED));

    // The other tab of the same dialog lists the registered servers.
    const listed = () => [...servers.querySelectorAll('li > span')].map((label) => label.getAttribute('title'));
    expect.soft(listed()).toEqual([KEPT, OTHER, ADDED]);
    // Removing one server leaves the others registered.
    servers.querySelectorAll<HTMLButtonElement>('li button')[1]!.click();
    expect(bemuseServerList.current()).toEqual([KEPT, ADDED]);
  } finally {
    render(nothing, servers);
    render(nothing, sources);
    servers.remove();
    sources.remove();
  }
});

test('the empty message follows the registered servers', () => {
  bemuseServerList.change(() => [KEPT]);
  const root = document.createElement('div');
  try {
    mountBemuseServerManager(root, {
      library: { loadBemuseServers: vi.fn(async () => {}) },
      setStatus: vi.fn(),
      saveSettings: vi.fn(),
    });
    expect(root.querySelector('.source-list-empty')).toBeNull();
    root.querySelector<HTMLButtonElement>('li button')!.click();
    expect(root.querySelector('.source-list-empty')?.textContent).toBeTruthy();
  } finally {
    render(nothing, root);
  }
});
