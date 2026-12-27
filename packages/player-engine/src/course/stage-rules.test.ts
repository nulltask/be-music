import { describe, expect, test } from 'vite-plus/test';
import type { GaugePick } from '../ruleset/gauge-type.ts';
import {
  isCourseHiSpeedLocked,
  isLR2GradeCourse,
  parseBeatorajaCourseData,
  parseLR2CourseFile,
  resolveCourseLaneOptions,
  resolveCourseLongNoteOverride,
  resolveCourseStagePlaySettings,
  resolveCourseStageSettings,
  resolveLR2GradeCoursePlaySettings,
  type CourseLaneOption,
} from './index.ts';

const MD5_A = '0123456789abcdef0123456789abcdef';

describe('course stage settings', () => {
  test('resolveCourseStageSettings reads the gauge set and judge constraint', () => {
    const course = parseBeatorajaCourseData({
      hash: [{ md5: MD5_A }],
      constraint: ['MIRROR', 'GAUGE_LR2', 'NO_GREAT'],
    })!;
    expect(resolveCourseStageSettings(course)).toEqual({ kind: 'grade', gaugeSet: 'lr2', judge: 'no-great' });
    expect(resolveCourseStageSettings({ ...course, kind: 'expert', constraints: [] })).toEqual({ kind: 'expert' });
  });

  test('resolveCourseLaneOptions follows the lane-option constraint on both sides and DP FLIP', () => {
    const picked = (random1P: CourseLaneOption, random2P: CourseLaneOption = 'RANDOM', dpFlip = true) => ({
      random1P,
      random2P,
      dpFlip,
    });
    const off = { random1P: 'OFF', random2P: 'OFF', dpFlip: false };
    // CLASS turns every lane option and FLIP off.
    expect(resolveCourseLaneOptions(['grade'], picked('MIRROR'))).toEqual(off);
    // MIRROR: a 1P MIRROR plays 2P on MIRROR with FLIP on; anything else turns them all off.
    expect(resolveCourseLaneOptions(['grade_mirror'], picked('MIRROR', 'OFF', false))).toEqual({
      random1P: 'MIRROR',
      random2P: 'MIRROR',
      dpFlip: true,
    });
    expect(resolveCourseLaneOptions(['grade_mirror'], picked('RANDOM', 'MIRROR'))).toEqual(off);
    // RANDOM keeps the plain random family on each side and leaves FLIP alone.
    expect(resolveCourseLaneOptions(['grade_random'], picked('S-RANDOM', 'SCATTER'))).toEqual({
      random1P: 'S-RANDOM',
      random2P: 'OFF',
      dpFlip: true,
    });
    expect(resolveCourseLaneOptions(['gauge_lr2'], picked('SCATTER', 'MIRROR', true))).toEqual(
      picked('SCATTER', 'MIRROR', true),
    );
  });

  test('isCourseHiSpeedLocked reads no_speed', () => {
    expect(isCourseHiSpeedLocked(['no_speed'])).toBe(true);
    expect(isCourseHiSpeedLocked(['grade'])).toBe(false);
  });
});

describe('LR2 GRADE course resets', () => {
  const lr2 = parseLR2CourseFile(
    `<courselist><course><title>Dan</title><type>2</type><hash>${'0'.repeat(10)}2${'0'.repeat(21)}${MD5_A}</hash></course></courselist>`,
  )[0]!;
  const picks = {
    gauge: 'EASY' as const,
    hiddenSudden1P: 'SUDDEN' as const,
    hiddenSudden2P: 'HID+SUD' as const,
    autoScratch1P: true,
    autoScratch2P: true,
    dpFlip: true,
    tempo: 1.2,
    random1P: 'MIRROR' as const,
  };

  test('tells an LR2 GRADE course from a table or beatoraja grade', () => {
    expect(isLR2GradeCourse(lr2)).toBe(true);
    expect(isLR2GradeCourse({ ...lr2, kind: 'expert' })).toBe(false);
    expect(isLR2GradeCourse({ kind: 'grade', source: { format: 'table', legacyGrade: true } })).toBe(false);
  });

  test('turns off what LR2 turns off when a GRADE course starts, keeping the rest', () => {
    expect(resolveLR2GradeCoursePlaySettings(lr2, picks)).toEqual({
      gauge: 'GROOVE',
      hiddenSudden1P: 'OFF',
      hiddenSudden2P: 'OFF',
      autoScratch1P: false,
      autoScratch2P: false,
      dpFlip: false,
      tempo: 1,
      random1P: 'MIRROR',
    });
    // HARD and DEATH stay.
    expect(resolveLR2GradeCoursePlaySettings(lr2, { ...picks, gauge: 'HARD' }).gauge).toBe('HARD');
    // A source-qualified pick is reset by its gauge type and keeps its source (#1171).
    const qualified = (gauge: 'lr2:EASY' | 'lr2:G-ATTACK' | 'beatoraja:EASY' | 'beatoraja:HARD' | 'dx:ASSIST-EASY') =>
      resolveLR2GradeCoursePlaySettings(lr2, { ...picks, gauge: gauge as GaugePick }).gauge;
    expect(qualified('lr2:EASY')).toBe('lr2:GROOVE');
    expect(qualified('lr2:G-ATTACK')).toBe('lr2:GROOVE');
    expect(qualified('beatoraja:EASY')).toBe('beatoraja:GROOVE');
    expect(qualified('beatoraja:HARD')).toBe('beatoraja:HARD');
    expect(qualified('dx:ASSIST-EASY')).toBe('dx:ASSIST-EASY');
    // Another course keeps every pick.
    expect(resolveLR2GradeCoursePlaySettings({ ...lr2, kind: 'expert' }, picks)).toBe(picks);
  });

  test('turns off the BATTLE modes, EXTRA MODE and the mania options LR2 turns off, and no option not given', () => {
    const options = {
      battleMode: 'D-BATTLE' as const,
      lr2ExtraMode: true,
      lr2AddNotes: 50,
      lr2Loudness: 50,
      lr2Gambol: 2 as const,
      lr2Earthquake: 30,
      lr2Acceleration: 'RANDOM' as const,
      lr2AddMines: 40,
    };
    expect(resolveLR2GradeCoursePlaySettings(lr2, options)).toEqual({
      battleMode: 'OFF',
      lr2ExtraMode: false,
      lr2AddNotes: 0,
      lr2Loudness: 0,
      lr2Gambol: 0,
      lr2Earthquake: 0,
      lr2Acceleration: 'OFF',
      // LR2 leaves ADD MINES on.
      lr2AddMines: 40,
    });
  });
});

describe('resolveCourseStagePlaySettings', () => {
  const picks = {
    random1P: 'RANDOM' as const,
    random2P: 'MIRROR' as const,
    dpFlip: true,
    gauge: 'EASY' as const,
    hiddenSudden1P: 'SUDDEN' as const,
    hiddenSudden2P: 'OFF' as const,
    autoScratch1P: true,
    autoScratch2P: false,
    tempo: 0.9,
  };

  test('grade_random keeps the plain lane option without the scratch-inclusive variant', () => {
    const definition = parseBeatorajaCourseData({ hash: [{ md5: MD5_A }], constraint: ['RANDOM'] })!;
    const selected = { ...picks, lr2RandomScratch1P: true, lr2RandomScratch2P: false };
    expect(resolveCourseStagePlaySettings(definition, selected)).toMatchObject({
      random1P: 'RANDOM',
      lr2RandomScratch1P: false,
      lr2RandomScratch2P: false,
    });
    expect(resolveCourseStagePlaySettings({ ...definition, constraints: [] }, selected)).toEqual(selected);
  });

  test('resets an LR2 GRADE course’s stage to what LR2 allows, lane options included', () => {
    const definition = parseLR2CourseFile(
      `<courselist><course><title>Dan</title><type>2</type><hash>${'0'.repeat(10)}2${'0'.repeat(21)}${MD5_A}</hash></course></courselist>`,
    )[0]!;
    expect(resolveCourseStagePlaySettings(definition, picks)).toEqual({
      random1P: 'OFF',
      random2P: 'OFF',
      dpFlip: false,
      gauge: 'GROOVE',
      hiddenSudden1P: 'OFF',
      hiddenSudden2P: 'OFF',
      autoScratch1P: false,
      autoScratch2P: false,
      tempo: 1,
    });
  });

  test('applies only the lane-option constraint to another course, passing other fields through', () => {
    const definition = parseBeatorajaCourseData({ hash: [{ md5: MD5_A }], constraint: ['MIRROR'] })!;
    expect(resolveCourseStagePlaySettings(definition, { ...picks, bga: true })).toEqual({
      ...picks,
      bga: true,
      random1P: 'OFF',
      random2P: 'OFF',
      dpFlip: false,
    });
    const free = parseBeatorajaCourseData({ hash: [{ md5: MD5_A }], constraint: [] })!;
    expect(resolveCourseStagePlaySettings(free, picks)).toEqual(picks);
  });
});

test('grade_random keeps R-RANDOM while grade and grade_mirror constrain it', () => {
  const picked = { random1P: 'R-RANDOM', random2P: 'R-RANDOM', dpFlip: true } as const;
  expect(resolveCourseLaneOptions(['grade_random'], picked)).toEqual(picked);
  for (const constraint of ['grade', 'grade_mirror'] as const)
    expect(resolveCourseLaneOptions([constraint], picked)).toEqual({ random1P: 'OFF', random2P: 'OFF', dpFlip: false });
});

test('grade_random permits SPIRAL at source option index 5', () => {
  const picked = { random1P: 'SPIRAL', random2P: 'SPIRAL', dpFlip: false } as const;
  expect(resolveCourseLaneOptions(['grade_random'], picked)).toEqual(picked);
  expect(resolveCourseLaneOptions(['grade'], picked)).toEqual({ random1P: 'OFF', random2P: 'OFF', dpFlip: false });
});

test('grade_random excludes ALL-SCR and H-RANDOM at source option indices above 5', () => {
  expect(
    resolveCourseLaneOptions(['grade_random'], { random1P: 'ALL-SCR', random2P: 'H-RANDOM', dpFlip: true }),
  ).toEqual({ random1P: 'OFF', random2P: 'OFF', dpFlip: true });
});

test('grade_random excludes RANDOM-EX', () => {
  expect(resolveCourseLaneOptions(['grade_random'], { random1P: 'RANDOM-EX', random2P: 'OFF', dpFlip: false })).toEqual(
    { random1P: 'OFF', random2P: 'OFF', dpFlip: false },
  );
});

test('grade_random excludes S-RANDOM-EX', () => {
  expect(
    resolveCourseLaneOptions(['grade_random'], { random1P: 'S-RANDOM-EX', random2P: 'OFF', dpFlip: false }),
  ).toEqual({ random1P: 'OFF', random2P: 'OFF', dpFlip: false });
});

test('course constraints preserve the separately selected SCATTER modes only when unconstrained', () => {
  const picked = { random1P: 'SCATTER', random2P: 'SCATTER-CORRECTED', dpFlip: false } as const;
  expect(resolveCourseLaneOptions([], picked)).toEqual(picked);
  expect(resolveCourseLaneOptions(['grade_random'], picked)).toEqual({
    random1P: 'OFF',
    random2P: 'OFF',
    dpFlip: false,
  });
});

test('LR2 grade courses retain P.ATTACK', () => {
  expect(
    resolveLR2GradeCoursePlaySettings(
      { kind: 'grade', source: { format: 'lr2crs', type: 2, header: '', hash: MD5_A } },
      {
        gauge: 'P-ATTACK',
        hiddenSudden1P: 'OFF',
        hiddenSudden2P: 'OFF',
        autoScratch1P: false,
        autoScratch2P: false,
        dpFlip: false,
        tempo: 1,
      },
    ),
  ).toMatchObject({ gauge: 'P-ATTACK' });
});

test('LR2 grade courses reset G.ATTACK to GROOVE and expert courses retain it', () => {
  const definition = {
    kind: 'grade' as const,
    source: { format: 'lr2crs' as const, type: 2, header: '', hash: MD5_A },
  };
  const settings = {
    gauge: 'G-ATTACK' as const,
    hiddenSudden1P: 'OFF' as const,
    hiddenSudden2P: 'OFF' as const,
    autoScratch1P: false,
    autoScratch2P: false,
    dpFlip: false,
    tempo: 1,
  };
  expect(resolveLR2GradeCoursePlaySettings(definition, settings).gauge).toBe('GROOVE');
  expect(resolveLR2GradeCoursePlaySettings({ ...definition, kind: 'expert' }, settings).gauge).toBe('G-ATTACK');
});

test('grade_random keeps RANDOM or a source-qualified S-RANDOM and drops a qualified CONVERGE', () => {
  const picked = { random1P: 'RANDOM', random2P: 'beatoraja:S-RANDOM', dpFlip: false } as const;
  expect(resolveCourseLaneOptions(['grade_random'], picked)).toEqual(picked);
  expect(
    resolveCourseLaneOptions(['grade_random'], { random1P: 'beatoraja:CONVERGE', random2P: 'OFF', dpFlip: false }),
  ).toEqual({ random1P: 'OFF', random2P: 'OFF', dpFlip: false });
});

test('a course that sets its long notes plays them without the Long Note Override', () => {
  expect(resolveCourseLongNoteOverride(['gauge_lr2', 'no_speed'], 'FORCE_HCN')).toBe('FORCE_HCN');
  for (const constraint of ['ln', 'cn', 'hcn'] as const)
    expect(resolveCourseLongNoteOverride([constraint], 'FORCE_HCN')).toBe('AUTO');
});
