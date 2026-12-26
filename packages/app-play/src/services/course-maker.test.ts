import { parseChart } from '@be-music/chart-parser';
import type { BrowserChartCollection } from '@be-music/player-browser/collection';
import type { SelectScene } from '@be-music/player-browser/host';
import type { LibraryChart } from '@be-music/player-scene-model';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { MadeCourseStore } from '../course-maker-store.ts';
import { CourseMakerService } from './course-maker.ts';

function chartEntry(id: string): LibraryChart {
  return {
    id,
    sourceId: 'drop1',
    sourceLabel: 'pack',
    sourceKind: 'directory',
    chartPath: `${id}.bms`,
    directoryLabel: 'pack',
    fileLabel: `${id}.bms`,
    title: id.toUpperCase(),
    totalNotes: 1,
    chart: parseChart('#00111:01\n#00118:01', 'bms'),
  };
}

const SONGS = ['a', 'b', 'c', 'd', 'e', 'f'].map(chartEntry);

function harness() {
  const statuses: string[] = [];
  const collection: BrowserChartCollection = { sources: [], charts: SONGS, errors: [] };
  const view = { setLibrary: vi.fn() };
  const refreshMadeCourses = vi.fn(async () => {});
  const service = new CourseMakerService({
    resolveChartHashes: async (entry) => ({ sha256: entry.id.repeat(64), md5: entry.id.repeat(32) }),
    collection: () => collection,
    refreshMadeCourses,
    selectView: () => view as unknown as SelectScene,
    setStatus: (text) => {
      statuses.push(text);
    },
  });
  return { service, statuses, collection, view, refreshMadeCourses };
}

beforeEach(() => {
  // Saving the courses needs IndexedDB, which the tests run without; the service reports it and goes on.
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('CourseMakerService', () => {
  test('plays a decided chart unless a course is being made, which takes it instead', async () => {
    const { service, statuses } = harness();
    expect(service.addChartToCourseBeingMade(SONGS[0]!)).toBe(false);
    service.maker.start('expert');
    expect(service.addChartToCourseBeingMade(SONGS[0]!)).toBe(true);
    await vi.waitFor(() => expect(statuses).toEqual(['Added A to the course (1 / 5)']));
    expect(service.maker.draft?.stages.map((stage) => stage.md5)).toEqual(['a'.repeat(32)]);
  });

  test('saves the course when one more chart is decided once it holds five', async () => {
    const { service, statuses, refreshMadeCourses } = harness();
    service.maker.start('grade');
    for (const entry of SONGS.slice(0, 5)) {
      service.addChartToCourseBeingMade(entry);
      await vi.waitFor(() => expect(service.maker.draft?.stages.length).toBe(SONGS.indexOf(entry) + 1));
    }
    expect(service.addChartToCourseBeingMade(SONGS[5]!)).toBe(true);
    expect(service.maker.draft).toBeUndefined();
    expect(service.maker.courses.map((course) => course.name)).toEqual(['DAN 1']);
    expect(statuses).toContain('Saved the course "DAN 1"');
    // The saved courses are listed again, even when this browser cannot keep them.
    await vi.waitFor(() => expect(refreshMadeCourses).toHaveBeenCalledTimes(1));
    expect(statuses).toContain('Could not save your courses in this browser; they last until the page is closed');
  });

  test('redraws the select screen with the same library while a course is being made', () => {
    const { service, collection, view } = harness();
    service.maker.start('nonstop');
    expect(view.setLibrary).toHaveBeenCalledTimes(1);
    expect(view.setLibrary.mock.calls[0]![0]).toBe(collection);
  });
});

describe('CourseMakerService in two tabs', () => {
  /** Makes a course of one song named `name`, and waits until it is saved and listed. */
  async function make({ service, refreshMadeCourses }: ReturnType<typeof harness>, name: string) {
    const relisted = refreshMadeCourses.mock.calls.length;
    service.maker.start('expert');
    await service.maker.append(SONGS[0]!);
    service.maker.rename(name);
    const course = service.maker.finish()!;
    await vi.waitFor(() => expect(refreshMadeCourses.mock.calls.length).toBe(relisted + 1));
    return course;
  }
  const names = ({ service }: ReturnType<typeof harness>) => service.maker.courses.map((course) => course.name);
  const saved = async () => (await new MadeCourseStore().load()).courses.map((course) => course.name);

  test('keeps the courses made in both, without bringing back a deleted one', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const [first, second] = [harness(), harness()];
    const own = await make(first, 'First');
    await make(second, 'Second');
    expect(await saved()).toEqual(['Second', 'First']);
    expect(names(second)).toEqual(['Second', 'First']);

    // The first tab learns of the other's course as it saves, and its own courses stay the ones its screens show.
    first.service.maker.stepDefaultConnection(1);
    await vi.waitFor(() => expect(names(first)).toEqual(['Second', 'First']));
    expect(first.service.maker.owns(own)).toBe(true);
    await vi.waitFor(() => expect(first.refreshMadeCourses).toHaveBeenCalledTimes(2));

    second.service.maker.deleteCourse(second.service.maker.courses[1]!);
    await vi.waitFor(() => expect(second.refreshMadeCourses).toHaveBeenCalledTimes(2));
    expect(await saved()).toEqual(['Second']);
    await make(first, 'Third');
    expect(await saved()).toEqual(['Third', 'Second']);
    // The setting the first tab changed outlived the other tab's saves.
    expect((await new MadeCourseStore().load()).defaultConnection).toBe(first.service.maker.defaultConnection);
    expect(first.service.maker.defaultConnection).not.toBe('fade');
  });

  test('keeps a course being made, and one finished while the last save was under way', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const [first, second] = [harness(), harness()];
    await make(second, 'Other');
    const { maker } = first.service;
    maker.start('expert');
    await maker.append(SONGS[0]!);
    maker.rename('One');
    maker.stepDefaultConnection(1);
    // The save has read the courses by now, and waits for IndexedDB.
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
    expect(names(first)).toEqual([]);
    maker.finish();
    maker.start('grade');
    await vi.waitFor(async () => expect((await saved()).sort()).toEqual(['One', 'Other']));
    await vi.waitFor(() => expect(names(first).sort()).toEqual(['One', 'Other']));
    expect(maker.draft?.kind).toBe('grade');
  });
});
