import { nothing, render } from 'lit';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { playerText } from '../../player-copy.ts';
import { registryOrigin } from '../../service-links.ts';
import { readStoredExternalSources } from '../../services/external-sources.ts';
import { mountExternalSourceManager } from './external-sources.ts';

const ID = '018bcfe5-6800-7000-8000-000000000010';
const registry = registryOrigin(location.hostname);

let root: HTMLElement;
const openLibraryAdd = vi.fn();
const answer = vi.fn<typeof fetch>();

beforeEach(() => {
  root = document.createElement('div');
  document.body.append(root);
  vi.stubGlobal('fetch', answer);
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
    openLibraryAdd,
  });
});
afterEach(() => {
  render(nothing, root);
  root.remove();
  localStorage.clear();
  vi.unstubAllGlobals();
  openLibraryAdd.mockReset();
  answer.mockReset();
});

const field = () => root.querySelector<HTMLInputElement>('input[type="url"]')!;
function paste(url: string) {
  field().value = url;
  field().dispatchEvent(new Event('input', { bubbles: true }));
  field().form!.requestSubmit();
}

test.each(['artist', 'team', 'package', 'course', 'table'])("adds the %s of a pasted page's URL", async (type) => {
  answer.mockResolvedValue(Response.json({ type, id: ID, name: 'Ann' }));
  paste(`${registry}/${type}s/ann`);
  // The field waits for the Registry's answer.
  expect(field().disabled).toBe(true);
  await vi.waitFor(() => expect(openLibraryAdd).toHaveBeenCalledWith({ type, id: ID }));
  expect(answer.mock.calls.map(([url]) => url)).toEqual([`${registry}/v0/pages/resolve?path=%2F${type}s%2Fann`]);
  expect(field().disabled).toBe(false);
  expect(field().value).toBe('');
  expect(readStoredExternalSources(localStorage)).toEqual([]);
});

test("adds the track of a Track page's URL without asking the Registry", async () => {
  paste(`${registry}/artists/ann/tracks/${ID}`);
  await vi.waitFor(() => expect(openLibraryAdd).toHaveBeenCalledWith({ type: 'track', id: ID }));
  expect(answer).not.toHaveBeenCalled();
});

test('says why a page cannot be added, and keeps the URL', async () => {
  const failures = playerText().shell.registryPageFailures;
  answer.mockResolvedValue(new Response(null, { status: 404 }));
  paste(`${registry}/packages/gone`);
  await vi.waitFor(() => expect(root.textContent).toContain(failures['not-found']));
  expect(field().value).toBe(`${registry}/packages/gone`);
  answer.mockRejectedValue(new TypeError('offline'));
  paste(`${registry}/packages/gone`);
  await vi.waitFor(() => expect(root.textContent).toContain(failures.unavailable));
  expect(field().disabled).toBe(false);
  expect(openLibraryAdd).not.toHaveBeenCalled();
});
