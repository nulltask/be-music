import { afterEach, expect, test } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser';
import type { LibraryChart, LibraryCourse } from '@be-music/player-skin-sdk';
import type { BeMusicPlaybackData, BeMusicPlaylist } from '../models.ts';
import { defineBeMusicElements } from '../register.ts';

defineBeMusicElements();

const playing: BeMusicPlaybackData = {
  currentSeconds: 10,
  durationSeconds: 90,
  playing: true,
  seekable: true,
  volume: 0.35,
  muted: false,
  fullscreen: false,
};

async function mount(data = playing) {
  const controls = document.createElement('be-music-playback-controls');
  const host = document.createElement('div');
  host.append(controls);
  document.body.append(host);
  controls.data = data;
  await controls.updateComplete;
  const root = controls.shadowRoot!;
  return {
    controls,
    host,
    seek: root.querySelector<HTMLInputElement>('[aria-label="Seek"]')!,
    button: (name: string) => root.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!,
    volume: root.querySelector<HTMLInputElement>('[aria-label="Volume"]')!,
  };
}

afterEach(() => document.body.replaceChildren());

test('keeps the dragged time through incoming playback frames and rejoins the clock on release', async () => {
  const { controls, host, seek } = await mount();
  const requests: number[] = [];
  host.addEventListener('seek-request', (event) => {
    requests.push((event as CustomEvent<{ seconds: number }>).detail.seconds);
  });
  expect(seek.valueAsNumber).toBe(10);
  expect(seek.getAttribute('aria-valuetext')).toBe('0:10 of 1:30');

  seek.dispatchEvent(new Event('pointerdown'));
  seek.value = '65';
  seek.dispatchEvent(new Event('input'));
  controls.data = { ...playing, currentSeconds: 11 };
  await controls.updateComplete;

  expect(requests).toEqual([65]);
  expect(seek.valueAsNumber).toBe(65);
  expect(seek.getAttribute('aria-valuetext')).toBe('1:05 of 1:30');

  seek.dispatchEvent(new Event('pointerup'));
  await controls.updateComplete;
  expect(requests).toEqual([65, 65]);
  expect(seek.valueAsNumber).toBe(11);
  expect(seek.getAttribute('aria-valuetext')).toBe('0:11 of 1:30');
});

test('honors a keyboard-only seek and disables seeking for unavailable or zero-length previews', async () => {
  const { controls, seek } = await mount();
  const requests: number[] = [];
  controls.addEventListener('seek-request', (event) => {
    requests.push((event as CustomEvent<{ seconds: number }>).detail.seconds);
  });
  seek.value = '24';
  seek.dispatchEvent(new Event('change'));
  expect(requests).toEqual([24]);
  controls.data = { ...playing, seekable: false };
  await controls.updateComplete;
  expect(seek.disabled).toBe(true);
  controls.data = { ...playing, durationSeconds: 0 };
  await controls.updateComplete;
  expect(seek.disabled).toBe(true);
  expect(seek.getAttribute('aria-valuetext')).toBe('0:00 of 0:00');
});

test('requests mute without discarding the volume and follows the player’s result', async () => {
  const { controls, volume, button } = await mount();
  const requests: unknown[] = [];
  for (const name of ['volume-change', 'pause-request', 'fullscreen-request']) {
    controls.addEventListener(name, (event) => requests.push([name, (event as CustomEvent).detail]));
  }
  button('Mute').click();
  button('Pause').click();
  button('Full screen').click();
  expect(requests).toEqual([
    ['volume-change', { volume: 0.35, muted: true }],
    ['pause-request', null],
    ['fullscreen-request', null],
  ]);
  controls.data = { ...playing, muted: true, playing: false, fullscreen: true };
  await controls.updateComplete;
  expect(volume.valueAsNumber).toBe(0);
  expect(button('Play')).not.toBeNull();
  expect(button('Exit full screen')).not.toBeNull();

  button('Unmute').click();
  volume.value = '0.6';
  volume.dispatchEvent(new Event('input'));
  expect(requests.slice(3)).toEqual([
    ['volume-change', { volume: 0.35, muted: false }],
    ['volume-change', { volume: 0.6, muted: false }],
  ]);
});

test('shows the options gear only when the host gives it options, with AUTO in its menu', async () => {
  const { controls, host, button } = await mount();
  const check = () => controls.shadowRoot!.querySelector<HTMLInputElement>('[part=auto-play] input');
  expect(button('Options')).toBeNull();

  const changes: boolean[] = [];
  host.addEventListener('auto-play-change', (event) => {
    changes.push((event as CustomEvent<{ autoPlay: boolean }>).detail.autoPlay);
  });
  controls.data = { ...playing, autoPlay: true };
  await controls.updateComplete;
  expect(check()).toBeNull();
  expect(button('Options').nextElementSibling).toBe(button('Full screen'));
  button('Options').click();
  await controls.updateComplete;
  expect(check()!.checked).toBe(true);
  check()!.click();
  expect(changes).toEqual([false]);

  controls.data = { ...playing, autoPlay: false };
  await controls.updateComplete;
  expect(check()!.checked).toBe(false);
  check()!.click();
  expect(changes).toEqual([false, true]);
});

test('requests each option of the menu, and closes it on Escape or a press outside', async () => {
  const { controls, host, button } = await mount({
    ...playing,
    options: { keySound: true, bgm: true, invisibleNotes: false, hiSpeed: 2 },
  });
  const root = controls.shadowRoot!;
  const menu = () => root.querySelector<HTMLElement>('[part=options-menu]');
  const requests: unknown[] = [];
  host.addEventListener('playback-option-change', (event) => requests.push((event as CustomEvent).detail));
  button('Options').click();
  await controls.updateComplete;
  expect(controls.optionsOpen).toBe(true);
  expect(root.activeElement).toBe(menu());
  const boxes = [...menu()!.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
  expect(boxes.map((box) => box.checked)).toEqual([true, true, false]);
  for (const box of boxes) box.click();
  const hiSpeed = root.querySelector<HTMLInputElement>('input[aria-label="Hi-speed"]')!;
  expect([hiSpeed.min, hiSpeed.max]).toEqual(['1', '10']);
  hiSpeed.value = '7.5';
  hiSpeed.dispatchEvent(new Event('input'));
  expect(requests).toEqual([
    { key: 'keySound', value: false },
    { key: 'bgm', value: false },
    { key: 'invisibleNotes', value: true },
    { key: 'hiSpeed', value: 7.5 },
  ]);

  controls.data = {
    ...playing,
    options: { keySound: true, bgm: true, invisibleNotes: false, hiSpeed: 1, hiSpeedLocked: true },
  };
  await controls.updateComplete;
  expect(hiSpeed.disabled).toBe(true);

  menu()!.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
  await controls.updateComplete;
  expect(menu()).toBeNull();
  button('Options').click();
  await controls.updateComplete;
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  await controls.updateComplete;
  expect(controls.optionsOpen).toBe(false);
});

const plain = parseBMS('#BPM 150\n#00111:01');

const playlist: BeMusicPlaylist = {
  heading: 'Pack',
  charts: [
    {
      id: 'a',
      title: 'First',
      subtitle: '[HYPER]',
      artist: 'Artist',
      genre: 'POP',
      playLevel: 7,
      totalNotes: 1,
      chart: parseBMS('#DIFFICULTY 3\n#BPM 150\n#00111:01'),
    },
    { id: 'b', title: 'Second', totalNotes: 1, chart: plain },
  ] as LibraryChart[],
  current: 1,
};

test('opens the playlist from a button left of the options gear, with the one playing marked', async () => {
  const { controls, button } = await mount({ ...playing, autoPlay: true });
  const root = controls.shadowRoot!;
  const menu = () => root.querySelector<HTMLElement>('[part=playlist-menu]');
  expect(button('Playlist')).toBeNull();

  controls.data = { ...playing, autoPlay: true, playlist };
  await controls.updateComplete;
  expect(button('Playlist').nextElementSibling).toBe(button('Options'));
  expect(menu()).toBeNull();
  button('Playlist').click();
  await controls.updateComplete;
  expect([controls.playlistOpen, controls.optionsOpen, controls.menuOpen]).toEqual([true, false, true]);
  expect(button('Playlist').getAttribute('aria-expanded')).toBe('true');
  expect(menu()!.querySelector('h2')!.textContent).toBe('Pack');
  const rows = [...menu()!.querySelectorAll<HTMLButtonElement>('li button')];
  expect(rows.map((row) => row.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
    '1 First [HYPER] Lv. 7 Artist · POP HYPER 5 KEYS · BPM 150 · 1 note · 0:02',
    'Second 5 KEYS · BPM 150 · 1 note · 0:02',
  ]);
  expect(rows.map((row) => row.getAttribute('aria-current'))).toEqual([null, 'true']);

  // The options replace it, and the other way round.
  button('Options').click();
  await controls.updateComplete;
  expect(menu()).toBeNull();
  expect(controls.optionsOpen).toBe(true);
  button('Playlist').click();
  await controls.updateComplete;
  expect(root.querySelector('[part=options-menu]')).toBeNull();
  button('Playlist').click();
  await controls.updateComplete;
  expect(controls.menuOpen).toBe(false);
});

test('requests the row picked, or leaving the play, and closes the playlist', async () => {
  const { controls, host, button } = await mount({ ...playing, playlist });
  const root = controls.shadowRoot!;
  const requests: unknown[] = [];
  for (const name of ['activate-request', 'quit-request'])
    host.addEventListener(name, (event) => requests.push([name, (event as CustomEvent).detail]));
  const open = async (): Promise<HTMLElement> => {
    button('Playlist').click();
    await controls.updateComplete;
    return root.querySelector<HTMLElement>('[part=playlist-menu]')!;
  };
  (await open()).querySelector<HTMLButtonElement>('li button')!.click();
  expect(controls.playlistOpen).toBe(false);
  await controls.updateComplete;
  const back = (await open()).querySelector<HTMLButtonElement>('[part=playlist-back]')!;
  expect(back.textContent!.trim()).toBe('Back to list');
  back.click();
  expect(controls.playlistOpen).toBe(false);
  expect(requests).toEqual([
    ['activate-request', { index: 0 }],
    ['quit-request', null],
  ]);
});

test('closes the playlist on Escape, with the focus back on its button, or on a press outside', async () => {
  const { controls, button } = await mount({ ...playing, playlist });
  const root = controls.shadowRoot!;
  const menu = () => root.querySelector<HTMLElement>('[part=playlist-menu]');
  button('Playlist').click();
  await controls.updateComplete;
  expect(root.activeElement).toBe(menu());
  // Incoming frames of the play leave the open playlist alone.
  const row = menu()!.querySelector('li button');
  controls.data = { ...playing, currentSeconds: 11, playlist };
  await controls.updateComplete;
  expect(menu()!.querySelector('li button')).toBe(row);
  menu()!.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
  await controls.updateComplete;
  expect(menu()).toBeNull();
  expect(root.activeElement).toBe(button('Playlist'));

  button('Playlist').click();
  await controls.updateComplete;
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  await controls.updateComplete;
  expect(controls.playlistOpen).toBe(false);
});

test('opens a long playlist on the one playing', async () => {
  const charts = Array.from({ length: 80 }, (_, index) => ({
    id: String(index),
    title: `Song ${index}`,
    totalNotes: 1,
    chart: plain,
  }));
  const { controls, host, button } = await mount({
    ...playing,
    playlist: { heading: 'Pack', charts: charts as LibraryChart[], current: 60 },
  });
  Object.assign(host.style, { containerType: 'size', height: '300px', width: '600px', paddingTop: '240px' });
  button('Playlist').click();
  await controls.updateComplete;
  const menu = controls.shadowRoot!.querySelector<HTMLElement>('[part=playlist-menu]')!;
  const list = menu.querySelector('ul')!.getBoundingClientRect();
  const row = menu.querySelector('[aria-current=true]')!.getBoundingClientRect();
  expect(menu.getBoundingClientRect().height).toBeLessThanOrEqual(240);
  expect(row.top).toBeGreaterThanOrEqual(list.top);
  expect(row.bottom).toBeLessThanOrEqual(list.bottom);
});

test('lists courses by their kind, and does not offer one with missing charts', async () => {
  const course = (id: string, playable: boolean) => ({
    id,
    definition: { name: id, kind: 'expert' },
    stages: [{ title: 'One' }, { title: 'Two' }],
    playable,
  });
  const { controls, button } = await mount({
    ...playing,
    playlist: { heading: 'Pack', courses: [course('A', true), course('B', false)] as unknown as LibraryCourse[] },
  });
  button('Playlist').click();
  await controls.updateComplete;
  const list = controls.shadowRoot!.querySelector('[part=playlist-menu] ul')!;
  expect(list.getAttribute('aria-label')).toBe('Courses');
  const rows = [...list.querySelectorAll<HTMLButtonElement>('button')];
  expect(
    rows.map((row) => [
      row.querySelector('.artist')!.textContent,
      row.querySelector('.stats')!.textContent!.trim(),
      row.disabled,
    ]),
  ).toEqual([
    ['One → Two', 'EXPERT · 2 stages', false],
    ['One → Two', 'EXPERT · 2 stages · Missing charts', true],
  ]);
});

test('names each icon button in a tooltip', async () => {
  const { controls } = await mount();
  const buttons = [...controls.shadowRoot!.querySelectorAll<HTMLButtonElement>('button[data-size="icon-sm"]')];
  expect(buttons.map((button) => [button.getAttribute('aria-label'), button.dataset.tooltip])).toEqual([
    ['Pause', 'Pause'],
    ['Mute', 'Mute'],
    ['Full screen', 'Full screen'],
  ]);
});

test('heads the sections of the playlist, and opens it on the one playing clear of the heading', async () => {
  const charts = Array.from({ length: 40 }, (_, index) => ({
    id: String(index),
    title: `Song ${Math.floor(index / 20)}`,
    artist: 'Artist',
    playLevel: 7,
    totalNotes: 1,
    chart: parseBMS('#DIFFICULTY 3\n#BPM 150\n#00111:01'),
  })) as LibraryChart[];
  const sections = [0, 1].map((song) => ({
    title: `Song ${song}`,
    artist: 'Artist',
    chartIds: charts.slice(song * 20, song * 20 + 20).map(({ id }) => id),
  }));
  const { controls, host, button } = await mount({
    ...playing,
    playlist: { heading: 'Pack', charts, sections, current: 30 },
  });
  Object.assign(host.style, { containerType: 'size', height: '300px', width: '600px', paddingTop: '240px' });
  button('Playlist').click();
  await controls.updateComplete;
  const menu = controls.shadowRoot!.querySelector<HTMLElement>('[part=playlist-menu]')!;
  expect([...menu.querySelectorAll('h3')].map((heading) => heading.textContent)).toEqual(['Song 0', 'Song 1']);
  const row = menu.querySelector<HTMLElement>('[aria-current=true]')!;
  expect(row.textContent!.replace(/\s+/g, ' ').trim()).toBe('HYPER Lv. 7 5 KEYS · BPM 150 · 1 note · 0:02');
  const header = menu.querySelectorAll('.section-header')[1]!.getBoundingClientRect();
  expect(header.top).toBeCloseTo(menu.querySelector('.rows')!.getBoundingClientRect().top, 0);
  expect(row.getBoundingClientRect().top).toBeGreaterThanOrEqual(header.bottom);
  expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(menu.getBoundingClientRect().bottom);
});
