import type { LibraryChart, LibraryEntry } from '@be-music/player-scene-model';
import { loadLR2SkinFromSourceFiles, type LR2BarLayout } from '@be-music/skin-lr2';
import { describe, expect, it, vi } from 'vite-plus/test';
import { makeChart } from '../../session/select/test-support.ts';
import type { FolderStatus } from '../beatoraja/select/folder-status.ts';
import {
  resolveLR2BarFacts,
  resolveLR2DialectBarFacts,
  type LR2BarFactsInput,
  type LR2DialectBarFactsInput,
} from './select-bar-facts.ts';

const NOW = Date.UTC(2026, 5, 1);
const HOUR = 3600 * 1000;

/** `#SRC_BAR_<name>` + `#DST_BAR_<name>` for each index. */
const parts = (name: string, ...indices: number[]): string[] =>
  indices.flatMap((index) => [
    `#SRC_BAR_${name},${index},0,0,0,10,10,1,1,0,0`,
    `#DST_BAR_${name},${index},0,0,0,10,10,0,255,255,255,255`,
  ]);

function layoutOf(...rows: string[]): LR2BarLayout {
  const text = ['#IMAGE,a.png', ...rows].join('\n');
  const skin = loadLR2SkinFromSourceFiles(new Map([['skin/main.csv', new TextEncoder().encode(text)]]));
  return skin!.barLayout;
}

const LR2_LAYOUT = layoutOf(...parts('BODY', 0, 1, 8), ...parts('TITLE', 0, 1), ...parts('LAMP', 0, 1, 2, 3, 4, 5));
const DIALECT_LAYOUT = layoutOf(
  ...parts('BODY', 0, 1, 2, 3, 4),
  ...parts('TITLE', 0, 1, 2, 3, 4, 5, 7, 8),
  ...parts('LAMP', 0, 1, 2, 3, 4, 5, 6),
  ...parts('MY_LAMP', 4),
  ...parts('RIVAL_LAMP', 0, 3, 5),
  ...parts('LABEL', 0, 1, 2, 3, 4),
  ...parts('TROPHY', 0, 1, 2),
  ...parts('GRAPH', 0),
);

const chart = (overrides: Partial<LibraryChart> = {}): LibraryChart => ({ ...makeChart('a', 'pack'), ...overrides });
const chartBar = (overrides: Partial<LibraryChart> = {}): LibraryEntry => ({ kind: 'chart', chart: chart(overrides) });
const FOLDER = { kind: 'folder', folder: { label: 'Pack', charts: [] } } as unknown as LibraryEntry;
const course = (overrides: object = {}) =>
  ({
    kind: 'course',
    course: { definition: { name: 'Dan' }, playable: true, stages: [], ...overrides },
  }) as unknown as LibraryEntry;

const NO_RECORDS: LR2BarFactsInput['records'] = { chart: () => undefined, course: () => undefined };
const withRival = (exScore: number | undefined, rivalExScore: number, lamp = 'HARD') =>
  ({
    chart: () => (exScore !== undefined ? { exScore, lamp } : undefined),
    course: () => undefined,
    scoreboard: () => ({
      players: 2,
      clearedPlayers: 1,
      rival: { name: 'Rival', exScore: rivalExScore, lamp: 'EX_HARD' },
    }),
  }) as unknown as LR2BarFactsInput['records'];

describe('resolveLR2BarFacts', () => {
  const facts = (entry: LibraryEntry, overrides: Partial<LR2BarFactsInput> = {}) =>
    resolveLR2BarFacts(entry, { layout: LR2_LAYOUT, records: NO_RECORDS, epochMs: NOW, ...overrides });

  it('titles a chart with its subtitle, a new one in the second look', () => {
    expect(facts(chartBar({ title: 'T', subtitle: '[S]' }))).toMatchObject({ title: 'T [S]', titleIndex: 0 });
    expect(facts(chartBar({ addedAtMs: NOW - HOUR })).titleIndex).toBe(1);
    expect(facts(chartBar({ addedAtMs: NOW - 25 * HOUR })).titleIndex).toBe(0);
  });

  it('draws the player’s and the rival’s lamps and how they compare on a chart the rival played', () => {
    expect(facts(chartBar(), { records: withRival(100, 200) })).toMatchObject({
      lamps: { myLamp: 'hard', rivalLamp: 'hard' },
      rival: 'lose',
    });
    const alone = facts(chartBar(), { records: withRival(100, 0) });
    expect(alone.lamps).toEqual({ lamp: 'hard' });
    expect(alone.rival).toBeUndefined();
  });

  it('draws NO PLAY on a folder and the record of a course', () => {
    expect(facts(FOLDER)).toMatchObject({ title: 'Pack', body: { kind: 'folder' }, lamps: { lamp: 'noplay' } });
    const records = { ...NO_RECORDS, course: () => ({ lamp: 'NORMAL', trophy: 'goldmedal' }) as never };
    const dan = facts(course(), { records });
    expect(dan).toMatchObject({ title: 'Dan', body: { kind: 'course' }, lamps: { lamp: 'clear' }, labels: [] });
    expect(dan.trophy).toBeUndefined();
  });
});

describe('resolveLR2DialectBarFacts', () => {
  const facts = (entry: LibraryEntry, overrides: Partial<LR2DialectBarFactsInput> = {}) =>
    resolveLR2DialectBarFacts(entry, {
      layout: DIALECT_LAYOUT,
      records: NO_RECORDS,
      epochMs: NOW,
      lnMode: 0,
      listedFolderStatusOf: () => undefined,
      ...overrides,
    });

  it('takes the body and the title look by beatoraja’s kind of bar', () => {
    const shown = (entry: LibraryEntry) => {
      const { body, titleIndex } = facts(entry);
      return [body?.kind, titleIndex];
    };
    expect(shown(chartBar())).toEqual(['song', 2]);
    expect(shown(chartBar({ addedAtMs: NOW }))).toEqual(['song', 3]);
    expect(shown(FOLDER)).toEqual(['folder', 4]);
    const added = { kind: 'folder', folder: { label: 'Pack', charts: [chart({ addedAtMs: NOW })] } };
    expect(shown(added as unknown as LibraryEntry)).toEqual(['folder', 5]);
    expect(shown(course())).toEqual(['newSongFolder', 7]);
    expect(shown(chartBar({ availability: 'unavailable' }))).toEqual(['rivalFolder', 8]);
    // No look of its own for a table: the first one.
    const table = { kind: 'folder', folder: { kind: 'difficulty-table', label: 'T', charts: [] } };
    expect(shown(table as unknown as LibraryEntry)).toEqual(['customFolder', 0]);
  });

  it('draws beatoraja’s lamps, and the rival’s over the player’s', () => {
    const records = withRival(100, 200, 'FULL_COMBO');
    expect(facts(chartBar(), { records: { ...records, scoreboard: () => undefined } }).lamps).toEqual({
      lamp: 'fullcombo',
    });
    // The skin has no picture of the player's own FULL COMBO: the plain lamp stands in.
    const facing = facts(chartBar(), { records });
    expect(facing.lamps).toEqual({ lamp: 'fullcombo', rivalLamp: 'exhard' });
    expect(facing.rival).toBeUndefined();
  });

  it('shows the level of a chart the library has, 0 without a readable one', () => {
    expect(facts(chartBar({ playLevel: 'X' })).level?.level).toBe(0);
    expect(facts(chartBar({ playLevel: 12, availability: 'unavailable' })).level).toBeUndefined();
  });

  it('labels the long notes of a chart by the player’s mode', () => {
    const entry: LibraryEntry = { kind: 'chart', chart: makeChart('ln', 'pack', { channels: ['11', '51'] }) };
    expect(facts(entry).labels).toEqual([0]);
    expect(facts(entry, { lnMode: 2 }).labels).toEqual([4]);
    expect(facts(chartBar()).labels).toEqual([]);
  });

  it('draws the trophy of a course, and no record of one drawn from a list of charts', () => {
    const records = { ...NO_RECORDS, course: vi.fn(() => ({ lamp: 'NORMAL', trophy: 'silvermedal' }) as never) };
    expect(facts(course(), { records })).toMatchObject({ trophy: 1, lamps: { lamp: 'clear' } });
    records.course.mockClear();
    const drawn = facts(course({ random: {} }), { records });
    expect(drawn.trophy).toBeUndefined();
    expect(drawn.lamps).toEqual({ lamp: 'noplay' });
    expect(records.course).not.toHaveBeenCalled();
  });

  it('lights a folder by its worst chart and shares its charts out by lamp', () => {
    const lamps = { NO_PLAY: 0, FAILED: 1, NORMAL: 2, FULL_COMBO: 1 };
    const status = { lamps: { total: 4, playable: 4, lamps }, ranks: [] } as unknown as FolderStatus;
    const listed = facts(FOLDER, { listedFolderStatusOf: () => status });
    expect(listed.lamps).toEqual({ lamp: 'failed' });
    expect([1, 5, 8].map((clear) => listed.distribution?.[clear])).toEqual([1, 2, 1]);
    const uncounted = facts(FOLDER);
    expect(uncounted.lamps).toEqual({ lamp: 'noplay' });
    expect(uncounted.distribution).toBeUndefined();
  });
});
