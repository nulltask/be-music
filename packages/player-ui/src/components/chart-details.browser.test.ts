import type { LibraryChart, LibraryCourse, LibraryEntry } from '@be-music/player-skin-sdk';
import { afterEach, expect, test } from 'vite-plus/test';
import { defineBeMusicElements } from '../register.ts';

defineBeMusicElements();

afterEach(() => document.body.replaceChildren());

const chart = { id: 's', title: 'Song', playLevel: 12, bpm: 150 } as unknown as LibraryChart;

async function actions(entry: LibraryEntry | undefined) {
  const details = document.createElement('be-music-chart-details');
  details.entry = entry;
  document.body.append(details);
  await details.updateComplete;
  return [...details.shadowRoot!.querySelectorAll('button')].map((button) => ({
    label: button.textContent!.trim(),
    disabled: button.disabled,
    variant: button.dataset.variant,
  }));
}

test('PLAY is filled and enabled on a chart', async () => {
  expect(await actions({ kind: 'chart', chart })).toEqual([
    { label: 'Play', disabled: false, variant: undefined },
    { label: 'Auto play', disabled: false, variant: 'outline' },
    { label: 'Readme', disabled: false, variant: 'outline' },
  ]);
});

test('PLAY turns into a disabled outline, like the other buttons, on a folder or with nothing selected', async () => {
  const disabled = [
    { label: 'Play', disabled: true, variant: 'outline' },
    { label: 'Auto play', disabled: true, variant: 'outline' },
    { label: 'Readme', disabled: true, variant: 'outline' },
  ];
  expect(await actions({ kind: 'folder', folder: { label: 'pack', charts: [chart] } } as LibraryEntry)).toEqual(
    disabled,
  );
  document.body.replaceChildren();
  expect(await actions(undefined)).toEqual(disabled);
});

test('keeps the place of what the Scoreboard knows until it is known, and has none without a Scoreboard', async () => {
  const details = document.createElement('be-music-chart-details');
  details.entry = { kind: 'chart', chart };
  document.body.append(details);
  await details.updateComplete;
  const block = () => details.shadowRoot!.querySelector<HTMLElement>('.scoreboard');
  expect(block()).toBeNull();
  details.scoreboard = () => undefined;
  await details.updateComplete;
  const height = block()!.getBoundingClientRect().height;
  expect(height).toBeGreaterThan(0);
  expect(block()!.textContent!.trim()).toBe('');
  details.bestRecord = () => ({ lamp: 'EASY', exScore: 700 });
  details.scoreboard = () => ({
    players: 340,
    clearedPlayers: 166,
    myRank: 12,
    rival: { name: 'A rival with a name far too long for the panel it is drawn in', exScore: 712, lamp: 'HARD' },
  });
  await details.updateComplete;
  expect([...block()!.querySelectorAll('p')].map((line) => line.textContent!.trim())).toEqual([
    '#12 / 340 players · 48% cleared',
    'A rival with a name far too long for the panel it is drawn in712 (-12)',
  ]);
  expect(block()!.getBoundingClientRect().height).toBe(height);
});

test('keeps resolution and retry available but does not offer automatic play for missing charts', async () => {
  const state = async (
    availability: LibraryChart['availability'],
    unavailableReason?: LibraryChart['unavailableReason'],
  ) => actions({ kind: 'chart', chart: { ...chart, availability, unavailableReason } } as LibraryEntry);
  expect((await state('unresolved')).slice(0, 2)).toMatchObject([
    { label: 'Details', disabled: false },
    { disabled: true },
  ]);
  expect((await state('unavailable', 'unreachable'))[0]).toMatchObject({ label: 'Play', disabled: false });
  expect((await state('unavailable', 'taken-down'))[0]?.disabled).toBe(true);
  expect((await state('unsupported'))[0]?.disabled).toBe(true);
});

test('offers details for missing course stages and allows courses with deliverable stages', async () => {
  const details = document.createElement('be-music-chart-details');
  details.lang = 'ja';
  document.body.append(details);
  const course: LibraryCourse = {
    id: 'dan',
    definition: {
      kind: 'grade',
      name: 'Dan',
      stages: [],
      constraints: [],
      trophies: [],
      release: false,
      source: { format: 'beatoraja-json' },
    },
    stages: [{ title: 'Missing' }],
    playable: false,
  };
  details.entry = { kind: 'course', course };
  await details.updateComplete;
  const buttons = () => [...details.shadowRoot!.querySelectorAll('button')];
  expect(details.shadowRoot!.textContent).toContain('開始不可');
  expect(buttons()[0]!.textContent.trim()).toBe('詳細');
  expect(buttons()[1]!.disabled).toBe(true);
  details.entry = {
    kind: 'course',
    course: { ...course, registryReleases: ['https://example.org/manifest'] },
  };
  await details.updateComplete;
  expect(details.shadowRoot!.textContent).toContain('オンライン');
  expect(buttons()[1]!.disabled).toBe(false);
});
