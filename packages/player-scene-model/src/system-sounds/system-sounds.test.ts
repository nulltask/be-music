import { describe, expect, test } from 'vite-plus/test';
import { makeChart, makeCourse } from '../test-support/library.ts';
import {
  browseSystemSound,
  hasResultJingle,
  LR2_SOUND_SET_SLOTS,
  resolveResultJingle,
  resolveResultJingles,
  startSystemSound,
  GUIDE_SOUND_SLOTS,
  SYSTEM_SOUND_SLOTS,
  systemSoundSetFromBeatoraja,
  type SystemSoundSet,
} from './system-sounds.ts';

const bytes = (value: number): Uint8Array => new Uint8Array([value]);

describe('LR2_SOUND_SET_SLOTS', () => {
  test('maps each LR2 sound set command to a slot', () => {
    expect(LR2_SOUND_SET_SLOTS.STOP).toBe('playStop');
    expect(LR2_SOUND_SET_SLOTS.SCRATCH).toBe('cursor');
    expect(LR2_SOUND_SET_SLOTS.PANEL_OPEN).toBe('optionOpen');
    expect(LR2_SOUND_SET_SLOTS.COURSEFAIL).toBe('courseFail');
    for (const slot of Object.values(LR2_SOUND_SET_SLOTS)) expect(SYSTEM_SOUND_SLOTS).toContain(slot);
  });
});

describe('systemSoundSetFromBeatoraja', () => {
  test('takes the cues and the select BGM by path, the jingles by bytes', () => {
    const set = systemSoundSetFromBeatoraja({
      paths: { playStop: 'sound/playstop.wav', cursor: 'sound/cursor.wav', cancel: 'sound/cancel.wav', decide: '' },
      selectBGMPath: 'BGM/select.wav',
      bgm: { clear: bytes(1), courseFail: bytes(2) },
    });
    expect(set).toEqual({
      playStop: { path: 'sound/playstop.wav' },
      cursor: { path: 'sound/cursor.wav' },
      cancel: { path: 'sound/cancel.wav' },
      selectBGM: { path: 'BGM/select.wav' },
      clear: { bytes: bytes(1) },
      courseFail: { bytes: bytes(2) },
    });
  });
});

describe('result jingles', () => {
  const lr2: SystemSoundSet = { clear: { bytes: bytes(1) }, fail: { bytes: bytes(2) }, result: { bytes: bytes(3) } };
  const beatoraja: SystemSoundSet = { clear: { bytes: bytes(11) }, courseClear: { bytes: bytes(12) } };

  test("plays the first set's jingles that has any, whole", () => {
    expect(resolveResultJingles([beatoraja, lr2], false)).toEqual({ clear: beatoraja.clear });
    expect(resolveResultJingles([lr2, beatoraja], false)).toEqual(lr2);
    expect(resolveResultJingles([{ cursor: { path: 'x' } }, lr2], false)).toEqual(lr2);
    expect(hasResultJingle({ cursor: { path: 'x' } })).toBe(false);
  });

  test("plays a course run's jingles, falling back to the clear and fail ones", () => {
    expect(resolveResultJingles([beatoraja], true)).toEqual({ clear: beatoraja.courseClear });
    expect(resolveResultJingles([lr2], true)).toEqual(lr2);
  });

  test('closes a result with its close sound, and a course result with the course one, falling back to it', () => {
    const closing: SystemSoundSet = { clear: { bytes: bytes(1) }, resultClose: { bytes: bytes(4) } };
    expect(resolveResultJingles([closing], false).close).toBe(closing.resultClose);
    expect(resolveResultJingles([closing], true).close).toBe(closing.resultClose);
    const course: SystemSoundSet = { ...closing, courseClose: { bytes: bytes(5) } };
    expect(resolveResultJingles([course], true).close).toBe(course.courseClose);
    expect(resolveResultJingles([course], false).close).toBe(course.resultClose);
    expect(resolveResultJingles([lr2], true).close).toBeUndefined();
    expect(systemSoundSetFromBeatoraja({ bgm: { resultClose: bytes(6), courseClose: bytes(7) } })).toEqual({
      resultClose: { bytes: bytes(6) },
      courseClose: { bytes: bytes(7) },
    });
  });

  test('picks the clear or fail jingle by the verdict, else the generic one', () => {
    expect(resolveResultJingle({ clear: lr2.clear, result: lr2.result }, true)).toBe(lr2.clear);
    expect(resolveResultJingle({ clear: lr2.clear, result: lr2.result }, false)).toBe(lr2.result);
    expect(resolveResultJingle({}, false)).toBeUndefined();
  });
});

describe('select cues', () => {
  test('play the cursor, folder, cancel and option-change cues for what a browse command did', () => {
    const move = { type: 'move', delta: 1 } as const;
    expect(browseSystemSound(move, { kind: 'cursor', from: 0, to: 1, delta: 1 })).toBe('cursor');
    expect(browseSystemSound({ type: 'open' }, { kind: 'folder-opened', folder: { label: 'x', charts: [] } })).toBe(
      'folderOpen',
    );
    expect(browseSystemSound({ type: 'close' }, { kind: 'folder-closed', folder: { label: 'x', charts: [] } })).toBe(
      'folderClose',
    );
    expect(browseSystemSound({ type: 'close' }, { kind: 'at-root' })).toBe('cancel');
    expect(browseSystemSound({ type: 'list', options: { sort: 'TITLE' } }, { kind: 'list-changed' })).toBe(
      'optionChange',
    );
    expect(browseSystemSound({ type: 'search', text: 'a' }, { kind: 'list-changed' })).toBeUndefined();
    expect(browseSystemSound(move, { kind: 'none' })).toBeUndefined();
  });

  test('play the decide cue for a chart or a playable course and the cancel cue for a course with a stage missing', () => {
    expect(startSystemSound({ kind: 'chart', chart: makeChart('a', 'P') })).toBe('decide');
    const tableChart = (availability: 'candidates' | 'unresolved') => ({ ...makeChart('t', 'P'), availability });
    expect(startSystemSound({ kind: 'chart', chart: tableChart('unresolved') })).toBe('cancel');
    expect(startSystemSound({ kind: 'chart', chart: tableChart('candidates') })).toBeUndefined();
    expect(startSystemSound({ kind: 'course', course: makeCourse('ok') })).toBe('decide');
    expect(startSystemSound({ kind: 'course', course: makeCourse('missing', { playable: false }) })).toBe('cancel');
    const onRegistry = makeCourse('registry', { playable: false, registryReleases: ['https://registry.test/r/1'] });
    expect(startSystemSound({ kind: 'course', course: onRegistry })).toBe('decide');
    expect(startSystemSound({ kind: 'folder', folder: { label: 'x', charts: [] } })).toBeUndefined();
  });
});

describe('GUIDE SE slots', () => {
  test('a beatoraja sound set gives its guide sounds by path', () => {
    const set = systemSoundSetFromBeatoraja({
      paths: { guidePG: 'sound/guide-pg.wav', guideMS: 'sound/guide-ms.wav' },
    });
    expect(set).toEqual({ guidePG: { path: 'sound/guide-pg.wav' }, guideMS: { path: 'sound/guide-ms.wav' } });
    for (const slot of GUIDE_SOUND_SLOTS) expect(SYSTEM_SOUND_SLOTS).toContain(slot);
    expect(GUIDE_SOUND_SLOTS).toEqual(['guidePG', 'guideGR', 'guideGD', 'guideBD', 'guidePR', 'guideMS']);
  });
});
