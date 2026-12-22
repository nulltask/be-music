import { expect, test, vi } from 'vite-plus/test';
import { registryOrigin } from '../../service-links.ts';
import { mountCourseTableManager } from './course-tables.ts';

test.each([true, false])('course publishing link respects local-only mode (%s)', (localOnly) => {
  const root = document.createElement('div');
  mountCourseTableManager(root, {
    localOnly,
    library: {
      importCourseTables: vi.fn(),
      removeCourseTable: vi.fn(),
      courseTableLabel: vi.fn(),
      onCourseTablesChange: vi.fn(),
    },
    setStatus: vi.fn(),
    saveSettings: vi.fn(),
  });
  const link = root.querySelector<HTMLAnchorElement>('a[href$="/studio/courses"]');
  if (localOnly) expect(link).toBeNull();
  else {
    expect(link?.href).toBe(registryOrigin(location.hostname) + '/studio/courses');
    expect(link?.textContent).toContain('Be-Music Registry');
    expect(link?.rel).toContain('noreferrer');
  }
});
