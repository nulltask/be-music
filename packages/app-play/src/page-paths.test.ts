import { expect, test } from 'vite-plus/test';
import { isPagePath } from './page-paths.ts';

test('a path names a page unless it ends with a file name', () => {
  for (const path of ['/', '/index.html', '/anything', '/a/b/', '/v1.2/page']) expect(isPagePath(path)).toBe(true);
  for (const path of ['/favicon.svg', '/assets/main-abc.js', '/assets/a.woff2', '/.well-known/x.json', '/sw.js'])
    expect(isPagePath(path)).toBe(false);
});
