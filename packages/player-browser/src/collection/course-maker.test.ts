import { parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import {
  CourseMaker,
  createDrawnRandomMixEntry,
  createRandomMixCandidate,
  createRandomMixChart,
  resolveCourseMakerFolders,
  type CourseMakerChange,
} from './course-maker.ts';
import { createChartHashLookup } from './course.ts';
import { createRandomMixCourse, type CourseDefinition } from '@be-music/player-engine/course';
import type { LibraryChart } from '@be-music/player-scene-model';

function chartEntry(id: string, text: string): LibraryChart {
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
    chart: parseChart(text, 'bms'),
  };
}

const SEVEN = ['a', 'b', 'c'].map((id) => chartEntry(id, '#00111:01\n#00118:01'));
const DOUBLE = chartEntry('d', '#00111:01\n#00121:01');
const MD5 = new Map([...SEVEN, DOUBLE].map((entry, index) => [entry.id, String(index + 1).repeat(32)]));

function maker(changes: CourseMakerChange[] = []): CourseMaker {
  return new CourseMaker({ md5Of: async (entry) => MD5.get(entry.id), onChange: (change) => changes.push(change) });
}

describe('CourseMaker', () => {
  test('makes a course from the songs decided, newest saved first', async () => {
    const changes: CourseMakerChange[] = [];
    const courses = maker(changes);
    expect(await courses.append(SEVEN[0]!)).toEqual({ ok: false, reason: 'not-making' });
    courses.start('nonstop');
    expect(courses.draft).toMatchObject({ kind: 'nonstop', name: '', stages: [] });
    expect(await courses.append(SEVEN[0]!)).toEqual({ ok: true });
    expect(await courses.append(SEVEN[1]!)).toEqual({ ok: true });
    expect(await courses.append(DOUBLE)).toEqual({ ok: false, reason: 'key-mode' });
    courses.rename('  Mine ');
    courses.stepDefaultConnection(2);
    const saved = courses.finish()!;
    expect(saved).toMatchObject({ name: 'Mine', kind: 'nonstop', keyMode: 7, connections: ['cut'] });
    expect(saved.stages.map((stage) => stage.md5)).toEqual([MD5.get('a'), MD5.get('b')]);
    courses.start('grade');
    await courses.append({ ...SEVEN[0]!, subtitle: '[SPA]' });
    // The draft keeps the song's subtitle for LR2's texts 160-164.
    expect(courses.draft?.stages[0]).toMatchObject({ title: 'A', subtitle: '[SPA]' });
    courses.cancel();
    expect(courses.draft).toBeUndefined();
    courses.start('expert');
    await courses.append(SEVEN[2]!);
    const second = courses.finish()!;
    expect(second.name).toBe('COURSE 1');
    expect(courses.courses).toEqual([second, saved]);
    expect(changes).toContain('courses');
    expect(changes).toContain('settings');
  });

  test.each([4, 6, 8])('makes a course of charts that declare #%sK, apart from other key modes', async (keys) => {
    const courses = maker();
    const declared = ['a', 'b'].map((id) => chartEntry(id, `#${keys}K\n#00111:01\n#00112:01`));
    courses.start('nonstop');
    expect(await courses.append(declared[0]!)).toEqual({ ok: true });
    expect(await courses.append(declared[1]!)).toEqual({ ok: true });
    expect(await courses.append(SEVEN[2]!)).toEqual({ ok: false, reason: 'key-mode' });
    expect(courses.finish()).toMatchObject({ keyMode: keys, stages: [{ title: 'A' }, { title: 'B' }] });
  });

  test('cancels or trims a course being made, and keeps an empty one unsaved', async () => {
    const courses = maker();
    courses.start('grade');
    expect(courses.finish()).toBeUndefined();
    await courses.append(SEVEN[0]!);
    await courses.append(SEVEN[1]!);
    courses.removeLast();
    expect(courses.draft?.stages.map((stage) => stage.title)).toEqual(['A']);
    courses.cancel();
    expect(courses.draft).toBeUndefined();
    expect(courses.courses).toEqual([]);
  });

  test('steps any connection of a long NONSTOP course from the one it has', () => {
    const stages = Array.from({ length: 12 }, (_, index) => ({ md5: `${index}`.padStart(32, '0'), keyMode: 7 }));
    const drawn = createRandomMixCourse('nonstop', stages, { defaultConnection: 'cut' })!;
    const courses = maker();
    courses.keepRandomMix(drawn);
    const stepped = courses.stepConnection(courses.stepConnection(drawn, 5, 1)!, 10, 1)!;
    expect(stepped.connections).toEqual(
      Array.from({ length: 11 }, (_, index) => (index === 5 || index === 10 ? 'cut-fit' : 'cut')),
    );
  });

  test('edits, renames and deletes a saved course', async () => {
    const courses = maker();
    courses.start('nonstop');
    await courses.append(SEVEN[0]!);
    await courses.append(SEVEN[1]!);
    const saved = courses.finish()!;
    const stepped = courses.stepConnection(saved, 0, -1)!;
    expect(stepped.connections).toEqual(['blank2']);
    expect(courses.stepConnection(saved, 0, 1)).toBeUndefined();
    const renamed = courses.renameCourse(stepped, 'Renamed')!;
    expect(courses.courses).toEqual([renamed]);
    courses.deleteCourse(renamed);
    expect(courses.courses).toEqual([]);
  });

  test('flags a saved course for IR once, then keeps its connections and constraints fixed', async () => {
    const changes: CourseMakerChange[] = [];
    const courses = maker(changes);
    courses.start('nonstop');
    await courses.append(SEVEN[0]!);
    await courses.append(SEVEN[1]!);
    const saved = courses.finish()!;
    expect(saved.release).toBe(false);
    expect(courses.isReadOnly(saved)).toBe(false);
    changes.length = 0;
    const flagged = courses.releaseCourse(saved)!;
    expect(flagged.release).toBe(true);
    expect(changes).toEqual(['courses']);
    expect(courses.courses).toEqual([flagged]);
    expect(courses.isReadOnly(flagged)).toBe(true);
    // One-way, as LR2's button 253: a flagged course stays flagged.
    expect(courses.releaseCourse(flagged)).toBeUndefined();
    expect(courses.releaseCourse(saved)).toBeUndefined();
    expect(courses.stepConnection(flagged, 0, 1)).toBeUndefined();
    expect(courses.setCourseConstraints(flagged, ['no_speed'])).toBeUndefined();
    expect(courses.courses).toEqual([flagged]);
    // Renaming and deleting still work, as LR2's ChangeCourseTitle and DeleteCourse do.
    const renamed = courses.renameCourse(flagged, 'Ranked')!;
    expect(renamed).toMatchObject({ name: 'Ranked', release: true });
    courses.deleteCourse(renamed);
    expect(courses.courses).toEqual([]);
  });

  test('reads a course it does not own as not read-only and refuses to flag it', () => {
    const courses = maker();
    const foreign: CourseDefinition = {
      name: 'Table course',
      kind: 'expert',
      stages: [],
      constraints: [],
      trophies: [],
      release: true,
      source: { format: 'beatoraja-json' },
    };
    expect(courses.isReadOnly(foreign)).toBe(false);
    expect(courses.releaseCourse({ ...foreign, release: false })).toBeUndefined();
  });
});

test('restores saved courses without reporting a change', async () => {
  const changes: CourseMakerChange[] = [];
  const source = maker();
  source.start('expert');
  await source.append(SEVEN[0]!);
  const saved = source.finish()!;
  const restored = maker(changes);
  restored.restore({ courses: [saved], defaultConnection: 'blank2' });
  expect(restored.courses).toEqual([saved]);
  expect(restored.defaultConnection).toBe('blank2');
  expect(restored.owns(saved)).toBe(true);
  expect(changes).toEqual([]);
});

test('sets the constraints of the course being made and of a saved one', async () => {
  const courses = maker();
  courses.start('grade');
  expect(courses.draft?.constraints).toEqual(['grade', 'gauge_lr2']);
  courses.setConstraints(['grade', 'no_speed']);
  await courses.append(SEVEN[0]!);
  const saved = courses.finish()!;
  expect(saved.constraints).toEqual(['grade', 'no_speed']);
  const edited = courses.setCourseConstraints(saved, ['grade_random', 'gauge_7k'])!;
  expect(edited.constraints).toEqual(['grade_random', 'gauge_7k']);
  expect(courses.courses).toEqual([edited]);
});

describe('resolveCourseMakerFolders', () => {
  test('lists each kind with its saved courses then a NEW COURSE bar', async () => {
    const courses = maker();
    courses.start('expert');
    await courses.append(SEVEN[0]!);
    courses.finish();
    const lookup = createChartHashLookup(SEVEN.map((entry) => ({ chart: entry, md5: MD5.get(entry.id)! })));
    const folders = resolveCourseMakerFolders(courses.courses, lookup);
    expect(folders.map((folder) => folder.label)).toEqual(['MY COURSES', 'MY NONSTOP', 'MY DAN']);
    const [made, add] = folders[0]!.courses!;
    expect(made).toMatchObject({ editable: true, playable: true, stages: [{ title: 'A' }] });
    expect(add).toMatchObject({ newCourse: true, definition: { kind: 'expert', name: 'NEW COURSE' } });
    // A RANDOM MIX bar follows NEW COURSE in the EXPERT and NONSTOP folders, not in GRADE.
    expect(folders.map((folder) => folder.courses!.map((entry) => entry.randomMix === true))).toEqual([
      [false, false, true],
      [false, true],
      [false],
    ]);
    expect(folders[1]!.courses![1]).toMatchObject({ definition: { kind: 'nonstop', name: 'RANDOM MIX' } });
  });
});

describe('RANDOM MIX', () => {
  const charts = [...SEVEN, DOUBLE].map((entry) => createRandomMixChart(entry, MD5.get(entry.id)!));

  test('reads a song as LR2 song database columns', () => {
    const song = createRandomMixChart({ ...SEVEN[0]!, chartPath: 'pack/x/a.bms', playLevel: '7.5' }, 'A'.repeat(32));
    expect(song).toMatchObject({ md5: 'a'.repeat(32), folder: 'drop1/pack/x', keyMode: 7, level: 7, title: 'A' });
    expect(createRandomMixChart(DOUBLE, MD5.get('d')!).keyMode).toBe(10);
  });

  test('keeps the last draw of a folder in place of the previous one, and a renamed one as the player own', () => {
    const changes: CourseMakerChange[] = [];
    const courses = maker(changes);
    courses.stepRandomMixSetting('stageCount', -2);
    expect(courses.randomMixSettings.stageCount).toBe(3);
    const first = courses.drawRandomMix('expert', 7, charts, () => 0);
    expect(first.ok && first.charts.length).toBe(1);
    expect(first.ok && first.course).toMatchObject({ name: 'RANDOM MIX', kind: 'expert', keyMode: 7 });
    const nonstop = courses.drawRandomMix('nonstop', 7, charts, () => 0);
    const second = courses.drawRandomMix('expert', 7, charts, () => 0);
    if (!first.ok || !second.ok || !nonstop.ok) throw new Error('draw failed');
    expect(courses.courses).toEqual([second.course, nonstop.course]);
    expect(courses.randomMixes).toEqual([second.course, nonstop.course]);
    const renamed = courses.renameCourse(second.course, 'Keep')!;
    courses.drawRandomMix('expert', 7, charts, () => 0);
    expect(courses.courses).toHaveLength(3);
    expect(courses.courses).toContain(renamed);
    // A flagged draw becomes the player's own too: the next draw keeps it.
    const kept = courses.courses[0]!;
    const flaggedDraw = courses.releaseCourse(kept)!;
    expect(courses.randomMixes).not.toContain(flaggedDraw);
    courses.drawRandomMix('expert', 7, charts, () => 0);
    expect(courses.courses).toHaveLength(4);
    expect(courses.courses).toContain(flaggedDraw);
    expect(courses.drawRandomMix('expert', 9, charts, () => 0)).toEqual({ ok: false, reason: 'no-candidates' });
    expect(courses.courses).toHaveLength(4);
    expect(changes).toContain('settings');
    expect(changes).toContain('courses');
    const entry = createDrawnRandomMixEntry(second.course, second.charts);
    expect(entry).toMatchObject({ id: 'maker:expert#0', playable: true, editable: true });
    expect(entry.stages.map((stage) => stage.chart)).toEqual(second.charts.map(({ chart }) => chart));
  });

  test('writes back min and max swapped by a draw, and restores the settings and draws', () => {
    const courses = maker();
    courses.stepRandomMixSetting('minLevel', 5);
    courses.stepRandomMixSetting('maxLevel', 1);
    courses.drawRandomMix('expert', 7, charts, () => 0);
    expect(courses.randomMixSettings).toMatchObject({ minLevel: 1, maxLevel: 5 });
    const restored = maker();
    restored.restore({
      courses: courses.courses,
      randomMixSettings: { ...courses.randomMixSettings, stageCount: 9 },
      randomMixes: courses.randomMixes,
    });
    expect(restored.randomMixSettings.stageCount).toBe(5);
    expect(restored.randomMixes).toEqual(courses.randomMixes);
  });

  test('reads a song as a RANDOM MIX candidate without its BPMs or hash', () => {
    const song = chartEntry('h', '#DIFFICULTY 4\n#PLAYLEVEL 12\n#00111:01\n#00118:01');
    expect(createRandomMixCandidate({ ...song, chartPath: 'pack/x/h.bms', playLevel: '12' })).toMatchObject({
      folder: 'drop1/pack/x',
      keyMode: 7,
      level: 12,
      difficulty: 4,
    });
    // A chart naming no difficulty carries the one the library estimates: by its subtitle here, else by its notes.
    const named = createRandomMixCandidate(chartEntry('n', '#SUBTITLE [ANOTHER]\n#00111:01'));
    expect(named).toMatchObject({ estimatedDifficulty: 4 });
    expect(named.difficulty).toBeUndefined();
    expect(createRandomMixCandidate(DOUBLE)).toMatchObject({ keyMode: 10, level: 0, estimatedDifficulty: 1 });
    expect(createRandomMixCandidate(DOUBLE).difficulty).toBeUndefined();
  });

  test('reads the key count a chart declares, whatever lanes it uses', () => {
    const declared = chartEntry('k', '#4K\n#00111:01');
    expect(createRandomMixChart(declared, 'a'.repeat(32)).keyMode).toBe(4);
    expect(createRandomMixCandidate(declared).keyMode).toBe(4);
    const hinted = chartEntry('m', '#00111:01');
    hinted.chart.bmson.info = { ...hinted.chart.bmson.info, modeHint: 'beat-7k' };
    expect(createRandomMixChart(hinted, 'b'.repeat(32)).keyMode).toBe(7);
    expect(createRandomMixCandidate(hinted).keyMode).toBe(7);
  });

  test('saves a played RANDOM MIX as a course of the player own', () => {
    const changes: CourseMakerChange[] = [];
    const courses = maker(changes);
    const drawn = courses.drawRandomMix('expert', 7, charts, () => 0);
    if (!drawn.ok) throw new Error('draw failed');
    // The kept draw is renamed and no longer the draw the next one replaces, even under the draw's own name.
    const saved = courses.saveRandomMix(drawn.course, 'RANDOM MIX');
    expect(saved).toMatchObject({ name: 'RANDOM MIX', stages: drawn.course.stages });
    expect(courses.courses).toEqual([saved]);
    expect(courses.randomMixes).toEqual([]);
    courses.drawRandomMix('expert', 7, charts, () => 0);
    expect(courses.courses).toHaveLength(2);
    expect(courses.courses).toContain(saved);
    // A draw that was not kept (an endless run's) joins as the newest course; a blank name keeps the course's.
    const unkept = { ...drawn.course, stages: [...drawn.course.stages, ...drawn.course.stages] };
    changes.length = 0;
    const added = courses.saveRandomMix(unkept, '  ');
    expect(added).toMatchObject({ name: 'RANDOM MIX', stages: unkept.stages });
    expect(courses.courses[0]).toBe(added);
    expect(courses.courses).toHaveLength(3);
    expect(courses.randomMixes).not.toContain(added);
    expect(changes).toEqual(['courses']);
    expect(courses.saveRandomMix(courses.courses[1]!, ' 2026-11-09 21:34 ').name).toBe('2026-11-09 21:34');
  });

  test('keeps a draw made elsewhere, and the dialog conditions across a restore', () => {
    const changes: CourseMakerChange[] = [];
    const courses = maker(changes);
    const drawn = courses.drawRandomMix('expert', 7, charts, () => 0);
    if (!drawn.ok) throw new Error('draw failed');
    const replacement = { ...drawn.course, stages: drawn.course.stages.slice(0, 1) };
    courses.keepRandomMix(replacement);
    expect(courses.courses).toEqual([replacement]);
    expect(courses.randomMixes).toEqual([replacement]);
    courses.setRandomMixConditions({ ...courses.randomMixConditions, keyMode: 14, count: 'infinity' });
    expect(courses.randomMixConditions).toMatchObject({ keyMode: 14, count: 'infinity' });
    expect(changes.at(-1)).toBe('settings');
    courses.setRandomMixSettings({ ...courses.randomMixSettings, maxBPM: 1234, bpmRange: 20 });
    expect(courses.randomMixSettings).toMatchObject({ maxBPM: 990, bpmRange: 20 });
    courses.setDefaultConnection('cut-fit');
    expect(courses.defaultConnection).toBe('cut-fit');
    const restored = maker();
    restored.restore({ courses: [], randomMixConditions: courses.randomMixConditions });
    expect(restored.randomMixConditions).toEqual(courses.randomMixConditions);
  });
});
