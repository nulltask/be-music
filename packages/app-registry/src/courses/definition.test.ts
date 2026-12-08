import { parseTableHeaderCourses } from '@be-music/player-engine/course';
import { describe, expect, test } from 'vite-plus/test';
import {
  constraintsForKind,
  courseFingerprints,
  courseIssues,
  emptyCourseDraft,
  exportCourse,
  normalizeCourseDraft,
  tableHeaderCourse,
  type PublishedCourseDefinition,
} from './definition.ts';

const MD5 = (digit: string) => digit.repeat(32);
const FP = (digit: string) => `bmfp0:${digit.repeat(64)}`;

const grade: PublishedCourseDefinition = {
  name: 'Dan 1',
  kind: 'grade',
  stages: [
    { md5: MD5('a'), sha256: 'b'.repeat(64), title: 'A', artist: 'Ann', chartFingerprint: FP('1') },
    { md5: MD5('c'), chartFingerprint: FP('2') },
  ],
  constraints: ['grade_mirror', 'gauge_lr2'],
  trophies: [{ name: 'Gold', missRate: 5, scoreRate: 80 }],
  keyMode: 7,
};

describe('Course definitions', () => {
  test('a table header course reads back as the same course', () => {
    const [[course]] = parseTableHeaderCourses({ name: 'Table', course: [[tableHeaderCourse(grade)]] }) as [[any]];
    expect(course).toMatchObject({
      name: 'Dan 1',
      kind: 'grade',
      constraints: ['grade_mirror', 'gauge_lr2'],
      trophies: [{ name: 'Gold', missRate: 5, scoreRate: 80 }],
      stages: [
        { md5: MD5('a'), sha256: 'b'.repeat(64), title: 'A', artist: 'Ann' },
        { md5: MD5('c'), title: 'course 2' },
      ],
    });
    expect(tableHeaderCourse({ ...grade, kind: 'nonstop', constraints: [] })).toBeUndefined();
  });

  test('a NONSTOP course has a fingerprint per placement and no beatoraja export', () => {
    const nonstop: PublishedCourseDefinition = { ...grade, kind: 'nonstop', constraints: [], connections: ['cut'] };
    const fingerprints = courseFingerprints(nonstop);
    expect(fingerprints.lr2).toMatch(/^bmcourse0:/);
    expect(fingerprints.lr2).not.toBe(fingerprints.intended);
    expect(courseFingerprints(grade).lr2).toBeUndefined();
    expect(() => exportCourse(nonstop, 'beatoraja')).toThrow('NONSTOP');
    expect(exportCourse(nonstop, 'lr2crs').body).toContain('<type>');
  });

  test('LR2 needs every stage’s MD5', () => {
    const sha256Only = { ...grade, stages: [{ sha256: 'b'.repeat(64), chartFingerprint: FP('1') }] };
    expect(() => exportCourse(sha256Only, 'lr2crs')).toThrow('MD5');
    expect(JSON.parse(exportCourse(sha256Only, 'beatoraja').body)).toHaveLength(1);
  });

  test('normalises constraints and connections', () => {
    const draft = normalizeCourseDraft({
      ...emptyCourseDraft('nonstop', 'N', 'public'),
      stages: [{ md5: MD5('a') }, { md5: MD5('b') }],
      constraints: ['no_good', 'no_great', 'ln'],
      connections: ['cut', 'fade', 'blank1'],
    });
    expect(draft.constraints).toEqual(['no_good', 'ln']);
    expect(draft.connections).toEqual(['cut']);
    expect(normalizeCourseDraft({ ...draft, kind: 'expert' }).connections).toBeUndefined();
  });

  test('makes the lane options follow the kind', () => {
    expect(constraintsForKind('expert', ['grade', 'grade_mirror', 'gauge_lr2'])).toEqual(['gauge_lr2']);
    expect(constraintsForKind('nonstop', ['grade_random', 'no_speed'])).toEqual(['no_speed']);
    expect(constraintsForKind('grade', ['gauge_lr2'])).toEqual(['grade', 'gauge_lr2']);
    expect(constraintsForKind('grade', ['grade_mirror', 'gauge_7k'])).toEqual(['grade_mirror', 'gauge_7k']);
  });

  test('says why a draft cannot be published', () => {
    const draft = emptyCourseDraft('grade', 'G', 'public');
    expect(courseIssues(draft)).toEqual(['Add at least one stage.']);
    const stages = [{ md5: MD5('a') }];
    expect(courseIssues({ ...draft, stages, constraints: [] })[0]).toContain('grade constraint');
    expect(courseIssues({ ...draft, stages, kind: 'expert' })[0]).toContain('Only a dan certification');
    expect(courseIssues({ ...draft, stages, trophies: [{ name: 'T', missRate: 0, scoreRate: 100 }] })[0]).toContain(
      '"T"',
    );
    expect(courseIssues({ ...draft, stages })).toEqual([]);
  });
});
