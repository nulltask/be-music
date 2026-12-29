import { createEmptyJSON } from '@be-music/chart-source';
import { parseBeatorajaCourseData, type NonstopConnection } from '@be-music/player-engine/course';
import type { LibraryChart, LibraryCourse } from '@be-music/player-scene-model';
import type { BeMusicChartBestRecord } from '@be-music/player-skin-sdk';
import { describe, expect, test } from 'vite-plus/test';
import {
  courseBestRecordKey,
  lookupCourseBestRecord,
  resolveCourseTarget,
  skipsCourseStageResult,
} from './course-result.ts';
import { seedPlaceholderChartFingerprint } from './services/library-chart-fingerprint.ts';

const MD5 = ['1', '2', '3'].map((digit) => digit.repeat(32));

function chartEntry(id: string): LibraryChart {
  return {
    id,
    sourceId: 'drop1',
    sourceLabel: 'pack',
    sourceKind: 'directory',
    chartPath: `${id}.bms`,
    directoryLabel: 'pack',
    fileLabel: `${id}.bms`,
    title: id,
    totalNotes: 10,
    chart: createEmptyJSON('bms'),
  };
}

function course(constraint: string[] = ['MIRROR', 'GAUGE_LR2', 'NO_SPEED', 'HCN']): LibraryCourse {
  const definition = parseBeatorajaCourseData({ name: 'Dan', hash: MD5.map((md5) => ({ md5 })), constraint })!;
  return {
    id: 'dan#0',
    definition,
    stages: ['a', 'b', 'c'].map((id) => ({ title: id, chart: chartEntry(id) })),
    playable: true,
  };
}

describe('resolveCourseTarget', () => {
  test('takes the target over the notes of the whole course', () => {
    const of = (scoreTarget: Parameters<typeof resolveCourseTarget>[0]['scoreTarget'], bestEXScore?: number) =>
      resolveCourseTarget(
        { scoreTarget, scoreTargetRate: 50 },
        { totalNotes: 270, ...(bestEXScore !== undefined ? { bestEXScore } : {}) },
      );
    expect(of('RATE_AAA')).toEqual({ name: 'RANK AAA', exScore: 480 });
    expect(of('MAX')).toEqual({ name: 'MAX', exScore: 540 });
    expect(of('SCORE_RATE')).toEqual({ name: 'SCORE RATE 50%', exScore: 270 });
    expect(of('RANK_NEXT', 300)).toEqual({ name: 'NEXT RANK', exScore: 320 });
  });

  test('reads NO DATA with a score of 0 for a target the course has no score for', () => {
    const options = { scoreTarget: 'IR_RANK_1', scoreTargetRate: 90 } as const;
    expect(resolveCourseTarget(options, { totalNotes: 270 })).toEqual({ name: 'NO DATA', exScore: 0 });
  });
});

describe('courseBestRecordKey', () => {
  test('courseBestRecordKey is stable across constraint order', () => {
    const a = courseBestRecordKey(course(['MIRROR', 'GAUGE_LR2']));
    expect(a).toBe(courseBestRecordKey(course(['GAUGE_LR2', 'MIRROR'])));
    expect(a).toBe(`course:grade:gauge_lr2+grade_mirror:${MD5.join(',')}`);
  });

  test('separates revised stage layouts from the records of an ordinary course', () => {
    const original = course();
    const revised = course();
    revised.stages[1]!.chart!.chart.bms.keyMode = 4;
    const other = course();
    other.stages[0]!.chart!.chart.bms.keyMode = 4;
    const ordinary = courseBestRecordKey(original);
    const key = courseBestRecordKey(revised);
    expect(key).not.toBe(ordinary);
    expect(key).not.toBe(courseBestRecordKey(other));
    const records = new Map<string, BeMusicChartBestRecord>([[ordinary, { lamp: 'HARD' }]]);
    expect(lookupCourseBestRecord(revised, records)).toBeUndefined();
    records.set(key, { lamp: 'NORMAL' });
    expect(lookupCourseBestRecord(revised, records)?.lamp).toBe('NORMAL');
    expect(lookupCourseBestRecord(original, records)?.lamp).toBe('HARD');
  });

  test('marks the stages whose charts are not read yet', () => {
    const entry = course();
    seedPlaceholderChartFingerprint(entry.stages[1]!.chart!.chart, 'bmfp0:x');
    delete entry.stages[2]!.chart;
    expect(courseBestRecordKey(entry)).toBe(
      courseBestRecordKey(course()).replace(`${MD5[1]},${MD5[2]}`, `v0:?:${MD5[1]},v0:?:${MD5[2]}`),
    );
  });

  test('courseBestRecordKey keys a NONSTOP course by its connections and placement', () => {
    const base = course([]);
    const nonstop = (connections: NonstopConnection[]): LibraryCourse => ({
      ...base,
      definition: { ...base.definition, kind: 'nonstop', connections },
    });
    const key = courseBestRecordKey(nonstop(['fade', 'cut', 'blank1']), 'intended');
    expect(key).toBe(courseBestRecordKey(nonstop(['fade', 'cut', 'blank1', 'blank2']), 'intended'));
    expect(key).not.toBe(courseBestRecordKey(nonstop(['cut', 'cut', 'blank1']), 'intended'));
    expect(key).not.toBe(courseBestRecordKey(nonstop(['fade', 'cut', 'blank1']), 'lr2'));
    // Other course kinds have no connections, so the placement does not split them.
    expect(courseBestRecordKey(base, 'lr2')).toBe(courseBestRecordKey(base));
  });
});

describe('skipsCourseStageResult', () => {
  test('skips every stage result when stage results are skipped', () => {
    expect(skipsCourseStageResult({ skipStageResults: true, autoPlay: false, courseGoesOn: false })).toBe(true);
  });

  test('skips an auto-played stage the course goes on after, as LR2 does, but not the last one', () => {
    expect(skipsCourseStageResult({ skipStageResults: false, autoPlay: true, courseGoesOn: true })).toBe(true);
    expect(skipsCourseStageResult({ skipStageResults: false, autoPlay: true, courseGoesOn: false })).toBe(false);
    expect(skipsCourseStageResult({ skipStageResults: false, autoPlay: false, courseGoesOn: true })).toBe(false);
  });
});

describe('lookupCourseBestRecord', () => {
  const dan = (): LibraryCourse => {
    const entry = course(['MIRROR']);
    return {
      ...entry,
      definition: {
        ...entry.definition,
        trophies: [
          { name: 'bronzemedal', missRate: 10, scoreRate: 50 },
          { name: 'goldmedal', missRate: 2.5, scoreRate: 85 },
        ],
      },
    };
  };

  test('reads the record kept under the course key, with the trophy its bests earn', () => {
    const records = new Map<string, BeMusicChartBestRecord>([
      [courseBestRecordKey(dan()), { lamp: 'FAILED', exScore: 52, missCount: 0 }],
    ]);
    // 30 notes: 52 / 60 = 86.7 % score, no BP. beatoraja grants trophies on the bests, cleared or not.
    expect(lookupCourseBestRecord(dan(), records)).toEqual({
      lamp: 'FAILED',
      exScore: 52,
      missCount: 0,
      trophy: 'goldmedal',
    });
    records.set(courseBestRecordKey(dan()), { lamp: 'NORMAL', exScore: 40, missCount: 3 });
    expect(lookupCourseBestRecord(dan(), records)?.trophy).toBe('bronzemedal');
  });

  test('has no record for a course never played, a random course or a NEW COURSE bar', () => {
    const records = new Map([[courseBestRecordKey(dan()), { lamp: 'HARD' as const }]]);
    expect(lookupCourseBestRecord(course(['GAUGE_LR2']), records)).toBeUndefined();
    expect(lookupCourseBestRecord({ ...dan(), newCourse: true }, records)).toBeUndefined();
    const random = { ...dan(), random: { name: 'r', stages: [], constraints: [], trophies: [] } };
    expect(lookupCourseBestRecord(random as unknown as LibraryCourse, records)).toBeUndefined();
    expect(lookupCourseBestRecord(dan(), records)).toEqual({ lamp: 'HARD' });
  });
});
