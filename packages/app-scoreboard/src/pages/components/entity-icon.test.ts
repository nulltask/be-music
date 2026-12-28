import { renderHTML } from '@be-music/service-web-theme/server';
import { describe, expect, test } from 'vite-plus/test';
import { EntityIcon, type EntityKind } from './entity-icon.ts';

const drawing = (kind: EntityKind) => {
  const icon = renderHTML(EntityIcon({ kind }));
  return [/lucide lucide-[a-z0-9-]+/.exec(icon)![0], /text-[a-z]+-600|text-muted-foreground/.exec(icon)![0]];
};

describe('EntityIcon', () => {
  test('draws what the Registry also shows with its icon and colour', () => {
    expect(drawing('course')).toEqual(['lucide lucide-list-music', 'text-rose-600']);
    expect(drawing('table')).toEqual(['lucide lucide-table-2', 'text-emerald-600']);
    expect(drawing('player')).toEqual(['lucide lucide-user-round', 'text-violet-600']);
    expect(drawing('rivals')).toEqual(['lucide lucide-users-round', 'text-violet-600']);
  });

  test('is decorative and names its kind', () => {
    const icon = renderHTML(EntityIcon({ kind: 'chart', size: 'lg' }));
    expect(icon).toContain('aria-hidden="true"');
    expect(icon).toContain('data-entity="chart"');
    expect(icon).toContain('[&amp;&gt;svg]:size-6');
  });
});
