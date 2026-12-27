import { describe, expect, it } from 'vite-plus/test';
import { parseLR2CourseFile } from './lr2crs.ts';
import { parseBeatorajaCourseFile, serializeBeatorajaCourseFile } from './beatoraja.ts';
import {
  appendCourseDraftStage,
  defaultCourseMakerConstraints,
  withCourseConstraints,
  buildLR2CourseHash,
  createCourseDraft,
  finishCourseDraft,
  LR2_COURSE_MAKER_MAX_STAGES,
  removeLastCourseDraftStage,
  serializeLR2CourseFile,
  stepLR2NonstopConnection,
  withNonstopConnection,
  type CourseDraft,
} from './maker.ts';

const MD5 = ['a', 'b', 'c', 'd', 'e', 'f'].map((digit) => digit.repeat(32));

function draftOf(kind: CourseDraft['kind'], count: number): CourseDraft {
  let draft = createCourseDraft(kind, 'My Course');
  for (let index = 0; index < count; index += 1) {
    const result = appendCourseDraftStage(draft, { md5: MD5[index]!, keyMode: 7, title: `Song ${index + 1}` });
    if (!result.ok) throw new Error(result.reason);
    draft = result.draft;
  }
  return draft;
}

describe('appendCourseDraftStage', () => {
  it('appends songs up to five, duplicates included', () => {
    const draft = draftOf('nonstop', 2);
    const again = appendCourseDraftStage(draft, { md5: MD5[0]!.toUpperCase(), keyMode: 7 });
    expect(again.ok && again.draft.stages.map((stage) => stage.md5)).toEqual([MD5[0], MD5[1], MD5[0]]);
    expect(
      appendCourseDraftStage(draftOf('nonstop', LR2_COURSE_MAKER_MAX_STAGES), { md5: MD5[5]!, keyMode: 7 }),
    ).toEqual({
      ok: false,
      reason: 'full',
    });
  });

  it("refuses a song in another key mode than the first one's, or without an MD5", () => {
    expect(appendCourseDraftStage(draftOf('expert', 1), { md5: MD5[1]!, keyMode: 14 })).toEqual({
      ok: false,
      reason: 'key-mode',
    });
    expect(appendCourseDraftStage(draftOf('expert', 0), { md5: 'xyz', keyMode: 7 })).toEqual({
      ok: false,
      reason: 'no-md5',
    });
  });

  it('drops the last song', () => {
    expect(removeLastCourseDraftStage(draftOf('grade', 3)).stages.map((stage) => stage.title)).toEqual([
      'Song 1',
      'Song 2',
    ]);
    expect(removeLastCourseDraftStage(draftOf('grade', 0)).stages).toEqual([]);
  });
});

describe('buildLR2CourseHash', () => {
  it('writes the connections, the type and the stage MD5s', () => {
    const hash = buildLR2CourseHash({ kind: 'nonstop', stageMD5s: MD5.slice(0, 2), connections: ['cut', 'blank2'] });
    expect(hash).toBe(`25${'0'.repeat(8)}1${'0'.repeat(21)}${MD5[0]}${MD5[1]}`);
    expect(buildLR2CourseHash({ kind: 'grade', stageMD5s: [MD5[0]!], connections: ['cut'] }).slice(0, 11)).toBe(
      `${'0'.repeat(10)}2`,
    );
  });
});

describe('finishCourseDraft', () => {
  it('gives a NONSTOP course the default connection after stages 1-5', () => {
    const course = finishCourseDraft(draftOf('nonstop', 3), { defaultConnection: 'blank1' })!;
    expect(course).toMatchObject({ name: 'My Course', kind: 'nonstop', keyMode: 7, connections: ['blank1', 'blank1'] });
    expect(course.source).toMatchObject({
      format: 'lr2crs',
      type: 1,
      header: `44444${'0'.repeat(5)}1${'0'.repeat(21)}`,
    });
    expect(course.stages.map((stage) => stage.title)).toEqual(['Song 1', 'Song 2', 'Song 3']);
  });

  it("starts every kind unranked, as LR2 (`ir = 0`) and beatoraja's editor do, and editing keeps it so", () => {
    for (const kind of ['expert', 'nonstop', 'grade'] as const) {
      expect(finishCourseDraft(draftOf(kind, 2))?.release).toBe(false);
    }
    const nonstop = finishCourseDraft(draftOf('nonstop', 2))!;
    expect(withNonstopConnection(nonstop, 0, 'cut').release).toBe(false);
    expect(withNonstopConnection({ ...nonstop, release: true }, 0, 'cut').release).toBe(true);
  });

  it('reads like an LR2 grade course, and refuses an empty course', () => {
    expect(finishCourseDraft(draftOf('grade', 1))?.constraints).toEqual(['grade', 'gauge_lr2']);
    expect(finishCourseDraft(draftOf('expert', 0))).toBeUndefined();
  });
});

describe('stepLR2NonstopConnection', () => {
  it("steps through LR2's order, wrapping both ways", () => {
    expect(stepLR2NonstopConnection('fade', 1)).toBe('fade-fit');
    expect(stepLR2NonstopConnection('blank2', 1)).toBe('fade');
    expect(stepLR2NonstopConnection('fade', -1)).toBe('blank2');
  });
});

describe('withNonstopConnection', () => {
  it('changes one connection in the course and its hash', () => {
    const course = withNonstopConnection(finishCourseDraft(draftOf('nonstop', 3))!, 1, 'cut-fit');
    expect(course.connections).toEqual(['fade', 'cut-fit']);
    expect(course.source.format === 'lr2crs' && course.source.hash.slice(0, 2)).toBe('03');
    // A connection past the last stage is kept in the header only, as LR2 does.
    const past = withNonstopConnection(course, 5, 'blank1');
    expect(past.connections).toEqual(['fade', 'cut-fit']);
    expect(past.source.format === 'lr2crs' && past.source.header[5]).toBe('4');
  });

  it('leaves other courses and slots alone', () => {
    const expert = finishCourseDraft(draftOf('expert', 2))!;
    expect(withNonstopConnection(expert, 0, 'cut')).toBe(expert);
    const nonstop = finishCourseDraft(draftOf('nonstop', 2))!;
    expect(withNonstopConnection(nonstop, 9, 'cut')).toBe(nonstop);
  });

  it('keeps the connections past the ten the hash holds', () => {
    const md5s = Array.from({ length: 13 }, (_, index) => index.toString(16).padStart(32, '0'));
    const long = finishCourseDraft(draftOf('nonstop', 1))!;
    const course = {
      ...long,
      stages: md5s.map((md5) => ({ md5 })),
      connections: Array.from({ length: 12 }, () => 'blank1' as const),
      source: { ...long.source, hash: `${(long.source as { header: string }).header}${md5s.join('')}` },
    } as typeof long;
    const edited = withNonstopConnection(course, 2, 'cut');
    expect(edited.connections).toHaveLength(12);
    expect(edited.connections![2]).toBe('cut');
    expect(edited.connections!.slice(10)).toEqual(['blank1', 'blank1']);
    expect(withNonstopConnection(edited, 11, 'fade-fit').connections!.slice(10)).toEqual(['blank1', 'fade-fit']);
    expect(withNonstopConnection(edited, 12, 'cut')).toBe(edited);
  });

  it('keeps the connections of a course whose hash holds others', () => {
    const drawn = finishCourseDraft({ ...draftOf('nonstop', 3) })!;
    const course = { ...drawn, connections: ['cut' as const, 'blank2' as const] };
    const edited = withNonstopConnection(course, 0, 'blank1');
    expect(edited.connections).toEqual(['blank1', 'blank2']);
    expect(edited.source.format === 'lr2crs' && edited.source.header.slice(0, 3)).toBe('450');
  });
});

describe('serializeLR2CourseFile', () => {
  it('writes courses parseLR2CourseFile reads back', () => {
    const nonstop = withNonstopConnection(finishCourseDraft(draftOf('nonstop', 3))!, 0, 'cut');
    const grade = finishCourseDraft({ ...draftOf('grade', 2), name: 'A & <B>' })!;
    const text = serializeLR2CourseFile([nonstop, grade]);
    const [readNonstop, readGrade] = parseLR2CourseFile(text);
    const strip = ({ stages, release: _release, ...rest }: typeof nonstop) => ({
      ...rest,
      stages: stages.map(({ md5 }) => ({ md5 })),
    });
    expect(strip(readNonstop!)).toEqual(strip(nonstop));
    expect(strip(readGrade!)).toEqual(strip(grade));
    // The format has no room for `release`: every course reads back released.
    expect([readNonstop?.release, readGrade?.release]).toEqual([true, true]);
  });

  it('rebuilds the hash of a course from another format, and skips one without MD5s', () => {
    const text = serializeLR2CourseFile([
      {
        name: 'Table',
        kind: 'expert',
        stages: [{ md5: MD5[0]! }],
        constraints: [],
        trophies: [],
        release: true,
        source: { format: 'beatoraja-json' },
      },
      {
        name: 'No MD5',
        kind: 'expert',
        stages: [{ sha256: 'f'.repeat(64) }],
        constraints: [],
        trophies: [],
        release: true,
        source: { format: 'beatoraja-json' },
      },
    ]);
    expect(parseLR2CourseFile(text).map((course) => course.name)).toEqual(['Table']);
  });

  it('writes every stage by default, and only the first maxStages when asked', () => {
    const md5s = Array.from({ length: 7 }, (_, index) => index.toString(16).padStart(32, '0'));
    const base = finishCourseDraft(draftOf('expert', 1))!;
    const long = {
      ...base,
      stages: md5s.map((md5) => ({ md5 })),
      source: { ...base.source, hash: `${(base.source as { header: string }).header}${md5s.join('')}` },
    } as typeof base;
    const table = { ...long, source: { format: 'beatoraja-json' as const } };
    const whole = parseLR2CourseFile(serializeLR2CourseFile([long, table]), { maxStages: Number.POSITIVE_INFINITY });
    expect(whole.map((course) => course.stages.length)).toEqual([7, 7]);
    const cut = parseLR2CourseFile(serializeLR2CourseFile([long, table], { maxStages: 5 }), {
      maxStages: Number.POSITIVE_INFINITY,
    });
    expect(cut.map((course) => course.stages.map((stage) => stage.md5))).toEqual([md5s.slice(0, 5), md5s.slice(0, 5)]);
  });
});

describe('course constraints', () => {
  it('starts a grade as an LR2 grade and the other kinds unconstrained', () => {
    expect(defaultCourseMakerConstraints('grade')).toEqual(['grade', 'gauge_lr2']);
    expect(defaultCourseMakerConstraints('expert')).toEqual([]);
    expect(finishCourseDraft(draftOf('grade', 1))!.constraints).toEqual(['grade', 'gauge_lr2']);
  });

  it('takes the constraints picked while making, one per group', () => {
    const draft = { ...draftOf('expert', 1), constraints: ['grade_random', 'no_speed', 'grade', 'hcn'] as const };
    expect(finishCourseDraft({ ...draft, constraints: [...draft.constraints] })!.constraints).toEqual([
      'grade_random',
      'no_speed',
      'hcn',
    ]);
  });

  it("replaces a saved course's constraints", () => {
    const course = finishCourseDraft(draftOf('grade', 2))!;
    expect(withCourseConstraints(course, ['grade', 'gauge_7k', 'no_good']).constraints).toEqual([
      'grade',
      'gauge_7k',
      'no_good',
    ]);
  });

  it('writes a beatoraja course file that keeps them, leaving NONSTOP out', () => {
    const grade = withCourseConstraints(finishCourseDraft({ ...draftOf('grade', 2), name: 'Dan' })!, [
      'grade',
      'gauge_7k',
    ]);
    const nonstop = finishCourseDraft(draftOf('nonstop', 2))!;
    const [read, ...rest] = parseBeatorajaCourseFile(serializeBeatorajaCourseFile([grade, nonstop]));
    expect(rest).toEqual([]);
    expect(read).toMatchObject({ name: 'Dan', kind: 'grade', constraints: ['grade', 'gauge_7k'] });
    expect(read!.stages.map((stage) => [stage.md5, stage.title])).toEqual([
      [MD5[0], 'Song 1'],
      [MD5[1], 'Song 2'],
    ]);
  });
});
