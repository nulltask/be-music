import { html, nothing, renderHTML } from '@be-music/service-web-theme/server';
import { expect, test } from 'vite-plus/test';
import { compactList, compactRow, numberedTitle } from './compact-list.ts';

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

test('a row with a detail page opens it from anywhere on the row, and keeps its own controls', () => {
  const row = renderHTML(
    compactRow({
      title: 'Song',
      href: '/tracks/1',
      end: html`<a href="/try">Try</a>`,
      extra: html`<button>Remove</button>`,
    }),
  );
  // One link, stretched over the row; never a link inside a link.
  expect(row).toMatch(/<a[^>]*after:absolute after:inset-0[^>]*data-row-link[^>]*href="\/tracks\/1"/);
  expect(row.match(/<a /g)).toHaveLength(2);
  expect(row).toMatch(/<li class="[^"]*relative[^"]*cursor-pointer/);
  // The row's other links and buttons sit above the stretched link.
  expect(row).toContain(':not([data-row-link])]:z-10');
  expect(renderHTML(compactRow({ title: 'Plain' }))).not.toContain('data-row-link');
});

test('a numbered title leads with its place in tabular figures', () => {
  expect(renderHTML(numberedTitle(3, 'Song'))).toBe('<span class="me-1 tabular-nums">3.</span>Song');
});
