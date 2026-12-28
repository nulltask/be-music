import { DeferredDroppedFile } from '@be-music/player-browser';
import { expect, test, vi } from 'vite-plus/test';
import { makeChartWith, makeCourse } from '../../../player-scene-model/src/test-support/library.ts';
import { setPlayerLang } from '../player-copy.ts';
import { reviewCourse } from './course-start-dialog.ts';

test('shows the key change and source before starting and allows backing out', async () => {
  setPlayerLang('en');
  const chart = makeChartWith('First', 'Local', { modeHint: 'beat-7k' });
  const other = makeChartWith('Second', 'Server', { modeHint: 'beat-14k' }, { bemuseServer: true });
  const course = { ...makeCourse('Event'), stages: [{ title: 'First', chart }] };
  const local = reviewCourse(course);
  const single = document.querySelector('dialog')!;
  expect(single.textContent).toContain('First · 7K · Local');
  single.querySelector<HTMLButtonElement>('button[value=back]')!.click();
  expect(await local).toBe(false);
  course.stages.push({ title: 'Second', chart: other });
  const reviewed = reviewCourse(course);
  const dialog = document.querySelector('dialog')!;
  expect(dialog.textContent).toContain('7K');
  expect(dialog.textContent).toContain('14K');
  expect(dialog.textContent).toContain('Bemuse');
  expect(dialog.textContent).toContain('key count changes');
  dialog.querySelector<HTMLButtonElement>('button[value=back]')!.click();
  expect(await reviewed).toBe(false);
  other.availability = 'unavailable';
  other.unavailableReason = 'offline';
  const blocked = reviewCourse(course);
  expect(document.querySelector('dialog button[value=start]')).toBeNull();
  document.querySelector('dialog')!.close();
  expect(await blocked).toBe(false);
});

test('confirms an ordered mix of local, Registry and Bemuse charts and blocks a missing stage', async () => {
  setPlayerLang('en');
  const course = {
    ...makeCourse('Mixed'),
    stages: [
      { title: 'A', chart: makeChartWith('a', 'Local', { modeHint: 'beat-7k' }) },
      {
        title: 'B',
        chart: makeChartWith(
          'registry:issuer:release:chart',
          'Server',
          { modeHint: 'beat-14k' },
          { availability: 'trial' },
        ),
      },
      {
        title: 'C',
        chart: makeChartWith('c', 'Server', { modeHint: 'beat-7k' }, { bemuseServer: true, availability: 'online' }),
      },
    ],
  };
  for (const stage of course.stages) stage.chart.catalogStats = { durationMs: 41000, noteCount: 123 };
  course.stages[0]!.chart.playLevel = 13.5;
  const answer = reviewCourse(course);
  const dialog = document.querySelector('dialog')!;
  expect(Array.from(dialog.querySelectorAll('li'), (row) => row.textContent.trim())).toEqual([
    'A · 7K · Local · Lv. 13.5 · 123 notes · 0:41',
    'B · 14K · Registry · 123 notes · 0:41',
    'C · 7K · Bemuse · 123 notes · 0:41',
  ]);
  expect(dialog.textContent).toContain('Estimated playing time · 2:03');
  expect(dialog.textContent).toContain(course.definition.kind.toUpperCase());
  dialog.querySelector<HTMLButtonElement>('button[value=start]')!.click();
  expect(await answer).toBe(true);
  const blocked = reviewCourse({ ...course, playable: false, stages: [...course.stages, { title: 'D' }] });
  const missing = document.querySelector('dialog')!;
  expect(missing.textContent).toContain('Missing');
  expect(missing.textContent).not.toContain('Estimated playing time');
  expect(missing.querySelector('button[value=start]')).toBeNull();
  missing.close();
  expect(await blocked).toBe(false);
});

test('a local mixed-key course explains the transition and cannot start with an unsupported stage', async () => {
  setPlayerLang('ja');
  try {
    const second = makeChartWith('DP', 'Local', { modeHint: 'beat-14k' });
    const course = {
      ...makeCourse('Switch'),
      stages: [
        { title: 'SP', chart: makeChartWith('SP', 'Local', { modeHint: 'beat-7k' }) },
        { title: 'DP', chart: second },
      ],
    };
    const review = reviewCourse(course);
    const dialog = document.querySelector('dialog')!;
    expect(dialog.textContent).toContain('キー数が変わります');
    expect(dialog.textContent).toContain('7K → 14K');
    dialog.querySelector<HTMLButtonElement>('button[value=start]')!.click();
    expect(await review).toBe(true);
    second.availability = 'unsupported';
    const blocked = reviewCourse(course);
    const warning = document.querySelector('dialog')!;
    expect(warning.textContent).toContain('このプレイヤーでは遊べない譜面です');
    expect(warning.querySelector('button[value=start]')).toBeNull();
    warning.close('start');
    expect(await blocked).toBe(false);
  } finally {
    setPlayerLang('en');
  }
});

test('a fresh controller back press closes course details without starting the course', async () => {
  let back = false;
  const pads = vi.spyOn(navigator, 'getGamepads').mockImplementation(() => [
    {
      index: 0,
      connected: true,
      id: 'beatmania IIDX controller',
      mapping: '',
      axes: [0],
      timestamp: 0,
      buttons: Array.from({ length: 10 }, (_, index) => ({
        pressed: index === 1 && back,
        touched: false,
        value: index === 1 && back ? 1 : 0,
      })),
    } as unknown as Gamepad,
  ]);
  try {
    const review = reviewCourse({
      ...makeCourse('Controller'),
      stages: [
        { title: 'Server', chart: makeChartWith('Server', 'Music', { modeHint: 'beat-7k' }, { bemuseServer: true }) },
      ],
    });
    expect(document.querySelector('dialog')?.open).toBe(true);
    back = true;
    await vi.waitFor(() => expect(document.querySelector('dialog')).toBeNull());
    expect(await review).toBe(false);
  } finally {
    document.querySelector('dialog')?.close();
    pads.mockRestore();
  }
});

test('shows known sample bytes without opening files and suppresses repeated Enter', async () => {
  setPlayerLang('en');
  const chart = makeChartWith('Song', 'Pack', { channels: ['11', '04'], modeHint: 'beat-7k' }, { bemuseServer: true });
  chart.chart.resources.bmp = { '01': 'movie.mp4' };
  chart.chart.resources.wav = { '01': 'kick.wav' };
  const open = vi.fn();
  const file = new DeferredDroppedFile({ name: 'kick.wav', file: open }, 'Pack/kick.wav', 2049);
  const video = new DeferredDroppedFile({ name: 'movie.mp4', file: open }, 'Pack/movie.mp4', 4097);
  const answer = reviewCourse(makeCourse('Audio', { stages: [{ title: 'Song', chart }] }), [
    {
      id: 'test',
      kind: 'directory',
      label: 'Pack',
      files: new Map([
        ['Pack/kick.wav', file],
        ['Pack/movie.mp4', video],
      ]),
    },
  ]);
  const dialog = document.querySelector('dialog')!;
  expect(dialog.textContent).toContain('Estimated audio download 3 KiB');
  expect(dialog.textContent).toContain('Estimated BGA download if enabled 5 KiB');
  expect(dialog.textContent).not.toContain('Estimated playing time');
  expect(open).not.toHaveBeenCalled();
  expect(dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, cancelable: true }))).toBe(
    false,
  );
  dialog.close();
  expect(await answer).toBe(false);
});
