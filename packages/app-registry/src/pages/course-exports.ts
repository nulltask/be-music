import type { CourseView } from '../courses/courses.ts';

/** A file a published Course is offered as, for a player's client. */
export interface CourseExport {
  format: 'lr2crs' | 'beatoraja';
  /** The client it is for, as the download menu names it. */
  label: string;
  href: string;
}

/**
 * The exports of a Course's current revision, as its page and its row in the Course list offer them: Lunatic Rave 2's
 * `.lr2crs` when every stage has the MD5 LR2 finds a chart by, and beatoraja's for any course but a nonstop one,
 * which beatoraja does not play.
 */
export function courseExports(course: Pick<CourseView, 'id' | 'kind' | 'currentRevision'>): CourseExport[] {
  const revision = course.currentRevision;
  if (revision === null) return [];
  const href = (format: CourseExport['format']) => `/v0/courses/${course.id}/export?format=${format}`;
  const exports: CourseExport[] = [];
  if (revision.definition.stages.every((stage) => stage.md5 !== undefined)) {
    exports.push({ format: 'lr2crs', label: 'Lunatic Rave 2 (LR2)', href: href('lr2crs') });
  }
  if (course.kind !== 'nonstop') exports.push({ format: 'beatoraja', label: 'beatoraja', href: href('beatoraja') });
  return exports;
}
