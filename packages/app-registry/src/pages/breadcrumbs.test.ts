import { renderHTML } from '@be-music/service-web-theme/server';
import { describe, expect, test } from 'vite-plus/test';
import { breadcrumbs } from './breadcrumbs.ts';

describe('breadcrumbs', () => {
  test('links every step but the last, which is the current page', () => {
    const trail = renderHTML(
      breadcrumbs('en', [
        { label: 'Tracks', href: '/tracks', kind: 'track' },
        { label: 'Ann', href: '/artists/ann', kind: 'artist' },
        { label: 'A <b> song', href: '/tracks/1', kind: 'track' },
      ]),
    );
    expect(trail).toContain('aria-label="Breadcrumb"');
    expect(trail.match(/<a\s/g)).toHaveLength(2);
    expect(trail).toMatch(/<a[^>]*href="\/tracks"/);
    expect(trail).toMatch(/<a[^>]*href="\/artists\/ann"/);
    expect(trail).not.toContain('href="/tracks/1"');
    expect(trail.match(/aria-current="page"/g)).toHaveLength(1);
    expect(trail).toContain('A &lt;b&gt; song');
    expect(trail.match(/›/g)).toHaveLength(2);
    expect(trail).toContain('data-entity="artist"');
  });

  test('a step without an address is plain text, and no steps render nothing', () => {
    const trail = renderHTML(breadcrumbs('ja', [{ label: 'Team' }, { label: 'Crew', kind: 'team' }]));
    expect(trail).toContain('aria-label="パンくずリスト"');
    expect(trail).not.toMatch(/<a\s/);
    expect(trail.match(/aria-current="page"/g)).toHaveLength(1);
    expect(renderHTML(breadcrumbs('en', [])).trim()).toBe('');
  });
});
