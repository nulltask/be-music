import { defineBeMusicElements } from '@be-music/player-ui';
import { expect, test, vi } from 'vite-plus/test';
import { SILENT_AUDIO } from '../../runtime/audio-analysis.ts';
import { SELECT_POLICIES } from './select-policy.ts';
import { SelectSession } from './select-session.ts';
import { makeChart, makeCollection } from './test-support.ts';

test('local navigation continues while a large Registry catalog loads and when it stops responding', async () => {
  const local = makeCollection(Array.from({ length: 30_000 }, (_, i) => makeChart(String(i), 'Local')));
  // Only the requested pages cross the boundary, even for a catalog of 100,000 charts.
  const catalog = Array.from({ length: 100_000 }, (_, i) => 'remote-' + i);
  const page = (count: number) => ({
    ...local,
    // Simulate a refreshed catalog changing the library order while the player scrolls.
    charts: count === 50 || count === 125 ? [...local.charts].reverse() : local.charts,
    categories: {
      explore: { newest: { charts: catalog.slice(0, count).map((id) => makeChart(id, 'Registry')), loading: true } },
    },
  });
  const session = new SelectSession({
    policy: SELECT_POLICIES['built-in'],
    library: page(0),
    sounds: {},
    now: () => performance.now(),
    audio: {
      playBGM: vi.fn(async () => true),
      stopBGM: vi.fn(),
      playCue: vi.fn(async () => true),
      playJingle: vi.fn(async () => true),
      stopOwned: vi.fn(),
      resume: vi.fn(),
      preview: { focus: vi.fn(), playWindow: vi.fn(), prepareWindows: vi.fn(), stop: vi.fn(), playing: false },
      analyzer: { sample: () => SILENT_AUDIO },
    },
    on: { start: vi.fn() },
  });
  defineBeMusicElements();
  const list = document.createElement('be-music-chart-list');
  document.body.append(list);
  const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  try {
    session.enter(0);
    // The Registry's folder is listed first: the library's is below it.
    session.dispatch({ type: 'browse', command: { type: 'move', delta: 1 } });
    session.dispatch({ type: 'activate' });
    session.dispatch({ type: 'activate' });
    session.frame(performance.now());
    const times: number[] = [];
    for (let i = 1; i <= 500; i++) {
      const start = performance.now();
      session.dispatch({ type: 'browse', command: { type: 'move', delta: 1 } });
      if (i === 50 || i === 100) session.setLibrary(page(i));
      const frame = session.frame(performance.now());
      times.push(performance.now() - start);
      expect(frame.browse.cursors.at(-1)).toBe(i);
      expect(session.focused()).toMatchObject({ kind: 'chart', chart: { id: String(i) } });
    }
    times.sort((a, b) => a - b);
    console.info(navigator.userAgent, 'SelectSession dispatch to frame (ms)', { p95: times[474], max: times.at(-1) });
    const rendered: number[] = [];
    const initial = session.frame(performance.now());
    list.entries = initial.entries;
    list.selectedIndex = initial.cursor;
    await list.updateComplete;
    await nextFrame();
    for (let i = 1; i <= 100; i++) {
      const start = performance.now();
      session.dispatch({ type: 'browse', command: { type: 'move', delta: 1 } });
      if (i === 25 || i === 50) session.setLibrary(page(100 + i));
      const frame = session.frame(performance.now());
      expect(session.focused()).toMatchObject({ kind: 'chart', chart: { id: String(500 + i) } });
      list.entries = frame.entries;
      list.selectedIndex = frame.cursor;
      await list.updateComplete;
      await nextFrame();
      await nextFrame();
      rendered.push(performance.now() - start);
      const current = list.shadowRoot!.querySelector('[aria-current=true]')!;
      const bounds = current.getBoundingClientRect();
      const viewport = list.shadowRoot!.querySelector('ul')!.getBoundingClientRect();
      expect(bounds.top).toBeGreaterThanOrEqual(viewport.top - 1);
      expect(bounds.bottom).toBeLessThanOrEqual(viewport.bottom + 1);
      expect(current.parentElement!.getAttribute('aria-posinset')).toBe(String(501 + i));
    }
    rendered.sort((a, b) => a - b);
    console.info('SelectSession through Lit and two animation frames (ms)', {
      p95: rendered[94],
      max: rendered.at(-1),
    });
  } finally {
    list.remove();
    session.dispose();
  }
}, 20000);
