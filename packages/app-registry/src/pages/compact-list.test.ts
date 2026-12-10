import { html, nothing, renderHTML } from '@be-music/service-web-theme/server';
import { expect, test } from 'vite-plus/test';
import { compactList, compactRow } from './compact-list.ts';

test('renders compact rows as a named list and omits absent details', () => {
  const list = renderHTML(
    compactList('Tracks', [
      compactRow({
        title: '<Long title>',
        details: [null, 'Ann', '', nothing, 0],
        end: html`<a href="/try">Try</a>`,
      }),
    ]),
  );
  expect(list).toMatch(/<ol[^>]*aria-label="Tracks"[^>]*data-compact-list/);
  expect(list).toContain('<li');
  expect(list).toContain('&lt;Long title&gt;');
  expect(list).toContain('title="Ann"');
  expect(list).toMatch(/>\s*0\s*<\/span\s*>/);
  expect(list.match(/>·</g)).toHaveLength(1);
  expect(list).toContain('href="/try"');
});
