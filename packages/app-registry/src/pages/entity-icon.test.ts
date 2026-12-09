import { renderHTML } from '@be-music/service-web-theme/server';
import { describe, expect, test } from 'vite-plus/test';
import { entityIcon, entityLabel, entityLink, type EntityKind } from './entity-icon.ts';

const KINDS: EntityKind[] = ['artist', 'team', 'track', 'compilation', 'course', 'table'];

describe('entity icons', () => {
  test('each kind has its own icon and colour, hidden from screen readers', () => {
    const icons = KINDS.map((kind) => renderHTML(entityIcon(kind)));
    for (const [index, icon] of icons.entries()) {
      expect(icon).toContain(`data-entity="${KINDS[index]}"`);
      expect(icon).toContain('aria-hidden="true"');
      expect(icon).toMatch(/<svg\s+class="lucide /);
    }
    const drawings = icons.map((icon) => /lucide lucide-[a-z0-9-]+/.exec(icon)![0]);
    const colours = icons.map((icon) => /text-[a-z]+-600/.exec(icon)![0]);
    expect(new Set(drawings).size).toBe(KINDS.length);
    expect(new Set(colours).size).toBe(KINDS.length);
  });

  test('a label and a link put the icon before the name, which stays escaped', () => {
    const label = renderHTML(entityLabel('team', 'A <b> team'));
    expect(label.indexOf('data-entity="team"')).toBeLessThan(label.indexOf('A &lt;b&gt; team'));
    const link = renderHTML(entityLink('course', '/courses/dan', 'Dan'));
    expect(link).toMatch(/<a [^>]*href="\/courses\/dan"/);
    expect(link.indexOf('data-entity="course"')).toBeLessThan(link.indexOf('Dan'));
  });
});
