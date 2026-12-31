import {
  CLEAR_LAMPS,
  DEFAULT_PLAY_OPTIONS,
  type BeMusicDOMSelectFrame,
  type LibraryChart,
  type LibraryEntry,
} from '@be-music/player-skin-sdk';
import { afterEach, expect, test } from 'vite-plus/test';
import { defineBeMusicElements } from '../register.ts';

defineBeMusicElements();

const CHART: LibraryEntry = {
  kind: 'chart',
  chart: { id: 'c', title: 'Song', artist: 'Artist', playLevel: 7, bpm: 150 } as LibraryChart,
};
const FOLDER: LibraryEntry = { kind: 'folder', folder: { label: 'Songs', charts: [CHART.chart] } };

function frame(parts: Partial<BeMusicDOMSelectFrame> = {}): BeMusicDOMSelectFrame {
  return {
    revision: 1,
    entries: [CHART, FOLDER],
    selectedIndex: 0,
    folderLabel: 'Songs',
    searchQuery: '',
    playOptions: { ...DEFAULT_PLAY_OPTIONS, gauge1P: 'lr2:HARD' },
    playOptionChoices: { gauge1P: ['GROOVE', 'HARD'], random1P: ['OFF', 'RANDOM'] },
    hasReadme: true,
    launching: false,
    ...parts,
  } as BeMusicDOMSelectFrame;
}

async function mount(initial = frame()) {
  const screen = document.createElement('be-music-select-screen');
  screen.frame = initial;
  document.body.append(screen);
  await screen.updateComplete;
  const events: [string, unknown][] = [];
  for (const name of ['search-change', 'back-request', 'play-request', 'readme-request', 'play-option-change'])
    screen.addEventListener(name, (event) => events.push([name, (event as CustomEvent).detail]));
  const root = screen.shadowRoot!;
  const details = root.querySelector('be-music-chart-details')!;
  const options = root.querySelector('be-music-play-options')!;
  await Promise.all([details.updateComplete, options.updateComplete]);
  return {
    screen,
    events,
    search: root.querySelector<HTMLInputElement>('input[type=search]')!,
    button: (name: string) =>
      [...details.shadowRoot!.querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => button.textContent!.trim() === name,
      )!,
    option: (label: string) => options.shadowRoot!.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!,
    back: root.querySelector<HTMLButtonElement>('.folder button')!,
  };
}

afterEach(() => document.body.replaceChildren());

test('renders nothing until it has a frame', async () => {
  const screen = document.createElement('be-music-select-screen');
  document.body.append(screen);
  await screen.updateComplete;
  expect(screen.shadowRoot!.querySelector('section')).toBeNull();
});

test('sends the typed query, clears it on Escape and leaves it alone while composing', async () => {
  const { search, events } = await mount();
  search.value = 'so';
  search.dispatchEvent(new InputEvent('input'));
  search.value = 'そ';
  search.dispatchEvent(new InputEvent('input', { isComposing: true }));
  search.dispatchEvent(new CompositionEvent('compositionend'));
  search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true }));
  search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(search.value).toBe('');
  expect(events).toEqual([
    ['search-change', { value: 'so' }],
    ['search-change', { value: 'そ' }],
    ['search-change', { value: '' }],
  ]);
});

test('marks an unparsable filter and focuses the search when asked before or after it renders', async () => {
  const { screen, search } = await mount(frame({ searchQuery: '?level>', searchError: 'Expected a number' }));
  expect(search.value).toBe('?level>');
  expect(search.getAttribute('aria-invalid')).toBe('true');
  expect(screen.shadowRoot!.querySelector('#search-error')!.textContent).toBe('Expected a number');
  screen.focusSearch();
  expect(screen.shadowRoot!.activeElement).toBe(search);

  const later = document.createElement('be-music-select-screen');
  document.body.append(later);
  later.focusSearch();
  later.frame = frame();
  await later.updateComplete;
  expect(later.shadowRoot!.activeElement).toBe(later.shadowRoot!.querySelector('input[type=search]'));
});

test('plays, auto plays and reads the selected chart, and goes back up a folder', async () => {
  const { events, button, back } = await mount();
  button('Play').click();
  button('Auto play').click();
  button('Readme').click();
  back.click();
  expect(events).toEqual([
    ['play-request', { autoPlay: false }],
    ['play-request', { autoPlay: true }],
    ['readme-request', null],
    ['back-request', null],
  ]);
});

test('offers no play on a folder, no README where there is none, and nothing while launching', async () => {
  const folder = await mount(frame({ selectedIndex: 1 }));
  expect(['Play', 'Auto play', 'Readme'].map((name) => folder.button(name).disabled)).toEqual([true, true, true]);
  folder.screen.remove();

  const noReadme = await mount(frame({ hasReadme: false }));
  expect(['Play', 'Readme'].map((name) => noReadme.button(name).disabled)).toEqual([false, true]);
  noReadme.screen.remove();

  const launching = await mount(frame({ launching: true }));
  expect([launching.search.disabled, launching.back.disabled, launching.button('Play').disabled]).toEqual([
    true,
    true,
    true,
  ]);
  expect(launching.option('Gauge').disabled).toBe(true);
});

test('shows a selected option off the offered cycle and sends a picked one', async () => {
  const { option, events } = await mount();
  const gauge = option('Gauge');
  expect([...gauge.options].map((choice) => choice.value)).toEqual(['GROOVE', 'HARD', 'lr2:HARD']);
  expect(gauge.value).toBe('lr2:HARD');
  gauge.value = 'HARD';
  gauge.dispatchEvent(new Event('change'));
  expect(events).toEqual([['play-option-change', { key: 'gauge1P', value: 'HARD' }]]);
});

test('edits folder filters locally and sends only the query to global search', async () => {
  const filter = { text: 'Song', source: 'Pack', playableOnly: false, lamp: 'HARD' as const, minBPM: 120 };
  const { screen, events } = await mount(frame({ folderFilter: filter }));
  const panel = screen.shadowRoot!.querySelector<HTMLDetailsElement>('.folder-filters')!;
  panel.open = true;
  screen.addEventListener('folder-filter-change', (event) =>
    events.push(['folder-filter-change', (event as CustomEvent).detail]),
  );
  const [query, source] = panel.querySelectorAll<HTMLInputElement>('input:not([type])');
  query!.value = '曲';
  query!.dispatchEvent(new InputEvent('input', { isComposing: true }));
  expect(events).toHaveLength(0);
  query!.dispatchEvent(new CompositionEvent('compositionend'));
  source!.value = 'Local';
  source!.dispatchEvent(new InputEvent('input'));
  const lamps = panel.querySelector<HTMLSelectElement>('select[aria-label="Clear lamp"]')!;
  expect([...lamps.options].map((choice) => choice.value)).toEqual(['', ...CLEAR_LAMPS]);
  expect(lamps.value).toBe('HARD');
  const rank = panel.querySelector<HTMLSelectElement>('select[aria-label="DJ level"]')!;
  rank.value = 'AAA';
  rank.dispatchEvent(new Event('change'));
  const bpm = panel.querySelector<HTMLInputElement>('input[type=number]')!;
  bpm.value = '135.5';
  bpm.dispatchEvent(new Event('change'));
  panel.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
  const [reset, globalSearch] = panel.querySelectorAll('button');
  globalSearch!.click();
  reset!.click();
  expect(events).toEqual([
    ['folder-filter-change', { ...filter, text: '曲' }],
    ['folder-filter-change', { ...filter, source: 'Local' }],
    ['folder-filter-change', { ...filter, djLevel: 'AAA' }],
    ['folder-filter-change', { ...filter, minBPM: 135.5 }],
    ['folder-filter-change', { ...filter, playableOnly: true }],
    ['search-change', { value: 'Song' }],
    ['folder-filter-change', null],
  ]);
});

test('reports hidden offline charts and clears only the playability condition', async () => {
  const filter = { text: 'Song', source: 'Pack', playableOnly: true, minNotes: 15 };
  const { screen, events } = await mount(frame({ folderFilter: filter, hiddenOfflineCount: 2, entries: [] }));
  screen.addEventListener('folder-filter-change', (event) =>
    events.push(['folder-filter-change', (event as CustomEvent).detail]),
  );
  const panel = screen.shadowRoot!.querySelector<HTMLDetailsElement>('.folder-filters')!;
  expect(panel.querySelector('summary')!.textContent).toContain('2 hidden while offline');
  panel.open = true;
  const button = [...panel.querySelectorAll('button')].find((item) =>
    item.textContent.includes('Include unplayable charts'),
  )!;
  button.click();
  expect(events).toEqual([['folder-filter-change', { ...filter, playableOnly: false }]]);
  screen.frame = frame({ folderFilter: filter, hiddenOfflineCount: 0 });
  await screen.updateComplete;
  expect(panel.textContent).not.toContain('hidden while offline');
  expect(panel.textContent).not.toContain('Include unplayable charts');
});

test('shows folder controls and accepts fractional chart levels', async () => {
  const { screen, events } = await mount(frame({ folderMenu: true, folderFilter: null }));
  screen.addEventListener('folder-filter-change', (e) =>
    events.push(['folder-filter-change', (e as CustomEvent).detail]),
  );
  const root = screen.shadowRoot!;
  expect(root.textContent).toContain('1/7 Category');
  const level = root.querySelectorAll<HTMLInputElement>('.folder-filters input[type=number]')[4]!;
  level.value = '14.5';
  level.dispatchEvent(new Event('change'));
  expect(events).toEqual([['folder-filter-change', expect.objectContaining({ minLevel: 14.5 })]]);
});
