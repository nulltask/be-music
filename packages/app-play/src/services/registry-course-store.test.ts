import { describe, expect, test } from 'vite-plus/test';
import { parseRegistryCourse, registryCourseKey, serializeRegistryCourse } from './registry-course-store.ts';
import { registryCourseOf } from './registry-library.ts';

const ISSUER = 'https://registry.example';
const BODY = {
  id: 'c1',
  name: 'Dan 1',
  currentRevision: {
    revision: 2,
    courseFingerprint: 'f'.repeat(64),
    definition: { kind: 'grade', stages: [{ sha256: 'a'.repeat(64), title: 'One' }], constraints: ['grade_mirror'] },
  },
};

describe('Registry course records', () => {
  const saved = { ...registryCourseOf(BODY)!, issuer: ISSUER, addedAt: 10 };

  test('keep the published definition and read the course from it again', () => {
    const stored = serializeRegistryCourse(saved);
    expect(stored).toEqual({
      version: 0,
      issuer: ISSUER,
      courseId: 'c1',
      revision: 2,
      courseFingerprint: 'f'.repeat(64),
      name: 'Dan 1',
      definition: BODY.currentRevision.definition,
      addedAt: 10,
    });
    expect(stored).not.toHaveProperty('course');
    // Through a structured clone, as IndexedDB keeps it.
    const read = parseRegistryCourse(structuredClone(stored));
    expect(read).toEqual(saved);
    // A stage known by its SHA-256 alone is kept: the record is not an LR2 course file.
    expect(read?.course.stages).toEqual([{ sha256: 'a'.repeat(64), title: 'One' }]);
    expect(read?.course.source).toEqual({ format: 'beatoraja-json' });
  });

  test('read nothing from a record of another revision or shape', () => {
    const stored = serializeRegistryCourse(saved);
    expect(parseRegistryCourse({ ...stored, version: 1 })).toBeUndefined();
    expect(parseRegistryCourse({ ...stored, courseId: 7 })).toBeUndefined();
    expect(parseRegistryCourse({ ...stored, definition: { kind: 'grade', stages: [] } })).toBeUndefined();
    expect(parseRegistryCourse('lr2crs')).toBeUndefined();
    expect(parseRegistryCourse(null)).toBeUndefined();
  });

  test('are keyed by Registry and Course', () => {
    expect(registryCourseKey(ISSUER, 'c1')).toBe('https://registry.example c1');
    expect(registryCourseKey(ISSUER, 'c1')).not.toBe(registryCourseKey('https://other.example', 'c1'));
  });
});
