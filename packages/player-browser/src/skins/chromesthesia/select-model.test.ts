import { describe, expect, it, vi } from 'vite-plus/test';
import {
  DEFAULT_PLAY_OPTIONS,
  type BeMusicFolderLamps,
  type BeMusicPlayOptions,
  type BeMusicSelectActions,
  type LibraryChart,
  type LibraryEntry,
  type LibraryFolder,
} from '@be-music/player-skin-sdk';
import {
  canStartFocusedEntry,
  focusedFolder,
  isFaintEntry,
  listScope,
  resolveQuickPlayOptions,
  stepNumber,
} from './select-model.ts';

const plainFolder: LibraryEntry = { kind: 'folder', folder: { label: 'F', charts: [] } };
const course = { kind: 'course', course: { id: 'c' } } as unknown as LibraryEntry;

describe('listScope', () => {
  it('names search results, folders at the root and in a folder of folders, else charts', () => {
    expect(listScope('abc', 'F', [plainFolder])).toBe('SEARCH RESULTS');
    expect(listScope(undefined, undefined, [plainFolder])).toBe('FOLDERS');
    expect(listScope(undefined, 'Registry', [plainFolder, plainFolder])).toBe('FOLDERS');
    expect(listScope(undefined, 'Dan', [course])).toBe('CHARTS');
    expect(listScope(undefined, 'Empty', [])).toBe('CHARTS');
  });
});

describe('canStartFocusedEntry', () => {
  it('lets PLAY and AUTO start a chart or a course', () => {
    expect(canStartFocusedEntry({ chart: {} })).toBe(true);
    expect(canStartFocusedEntry({ chart: { availability: 'unresolved' } })).toBe(true);
    expect(canStartFocusedEntry({ chart: { availability: 'unavailable' } })).toBe(false);
    expect(canStartFocusedEntry({ chart: { availability: 'unsupported' } })).toBe(false);
    // A server out of reach may answer the next time.
    expect(canStartFocusedEntry({ chart: { availability: 'unavailable', unavailableReason: 'unreachable' } })).toBe(
      true,
    );
    expect(canStartFocusedEntry({ course: {} })).toBe(true);
  });

  it('disables them on a folder or with no bar under the cursor', () => {
    expect(canStartFocusedEntry({})).toBe(false);
    expect(canStartFocusedEntry({ chart: undefined, course: undefined })).toBe(false);
  });
});

const chart = (id: string, availability?: LibraryChart['availability']) =>
  ({ id, ...(availability === undefined ? {} : { availability }) }) as LibraryChart;
const folder = (over: Partial<LibraryFolder> = {}): LibraryEntry => ({
  kind: 'folder',
  folder: { label: 'Insane', charts: [chart('a'), chart('b', 'unresolved')], ...over },
});
const LAMPS = { total: 2, playable: 1, lamps: { HARD: 1 } } as BeMusicFolderLamps;
const frame = (entry: LibraryEntry) => ({
  entries: [entry],
  selectedIndex: 0,
  folderLamps: () => LAMPS,
});

describe('focusedFolder', () => {
  it('names the folder under the cursor, with its size and lamps', () => {
    expect(focusedFolder(frame(folder()))).toEqual({
      title: 'Insane',
      detail: '2 charts',
      lamps: LAMPS,
    });
  });

  it('is nothing on a chart, on the loading bar, or on an empty list', () => {
    expect(focusedFolder(frame({ kind: 'chart', chart: chart('a') }))).toBeUndefined();
    expect(focusedFolder(frame(folder({ kind: 'loading' })))).toBeUndefined();
    expect(focusedFolder({ entries: [], selectedIndex: 0 })).toBeUndefined();
  });
});

describe('isFaintEntry', () => {
  it('is a bar that cannot be played or opened as it stands', () => {
    expect(isFaintEntry(folder())).toBe(false);
    expect(isFaintEntry(folder({ disabled: true }))).toBe(true);
    expect(isFaintEntry({ kind: 'chart', chart: chart('a') })).toBe(false);
    expect(isFaintEntry({ kind: 'chart', chart: chart('a', 'online') })).toBe(false);
    for (const availability of ['unresolved', 'looking', 'unavailable', 'unsupported'] as const) {
      expect(isFaintEntry({ kind: 'chart', chart: chart('a', availability) }), availability).toBe(true);
    }
  });
});

describe('resolveQuickPlayOptions', () => {
  const resolve = (over: Partial<BeMusicPlayOptions> = {}, focusedChart?: LibraryChart) => {
    const setPlayOption = vi.fn();
    const cyclePlayOption = vi.fn();
    const options = resolveQuickPlayOptions({
      playOptions: { ...DEFAULT_PLAY_OPTIONS, ...over },
      actions: { setPlayOption, cyclePlayOption } as unknown as BeMusicSelectActions,
      focusedChart,
    });
    return { options, named: (label: string) => options.find((option) => option.label === label)!, setPlayOption };
  };

  it('offers six options, and the 2P side on a double play chart', () => {
    expect(resolve().options.map(({ label }) => label)).toEqual([
      'NOTES',
      'GAUGE',
      'HS-FIX',
      'HI-SPEED',
      'SUDDEN+',
      'COVER HEIGHT',
    ]);
    const events = ['11', '18', '21', '28'].map((channel) => ({ measure: 0, position: [0, 1], channel, value: '01' }));
    const double = {
      ...chart('dp'),
      chartPath: 'dp.bms',
      chart: { events, bms: { controlFlow: [] } },
    } as unknown as LibraryChart;
    expect(resolve({}, double).options.map(({ label }) => label)).toEqual([
      'NOTES 1P',
      'GAUGE',
      'HS-FIX',
      'HI-SPEED',
      'SUDDEN+',
      'COVER HEIGHT',
      'NOTES 2P',
      'DP FLIP',
    ]);
  });

  it('leaves HS-FIX alone while the hi-speed is measured or classic', () => {
    expect(resolve({ floatingHiSpeed: false, normalHiSpeedLevel: 0 }).named('HS-FIX').step).toBeDefined();
    expect(resolve({ floatingHiSpeed: true }).named('HS-FIX').step).toBeUndefined();
    expect(resolve({ normalHiSpeedLevel: 5 }).named('HS-FIX').step).toBeUndefined();
  });

  it('turns SUDDEN+ on with the lane cover, and keeps HIDDEN beside it', () => {
    const { named, setPlayOption } = resolve({ laneCover: false, hiddenSudden1P: 'HIDDEN' });
    named('SUDDEN+').step!(1);
    expect(setPlayOption.mock.calls).toEqual([
      ['laneCover', true],
      ['hiddenSudden1P', 'HID+SUD'],
    ]);
  });
});

describe('stepNumber', () => {
  it('stops at each end once, then comes round to the other', () => {
    expect(stepNumber(0.9, 0.2, 0.5, 1)).toBe(1);
    expect(stepNumber(1, 0.2, 0.5, 1)).toBe(0.5);
    expect(stepNumber(0.5, -0.2, 0.5, 1)).toBe(1);
  });
});
