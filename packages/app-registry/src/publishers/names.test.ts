import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, test } from 'vite-plus/test';

const SOURCE_DIR = join(import.meta.dirname, '..');

/** What an update of `publishers` sets: the argument of drizzle's `set`, or the SQL after `set`. */
const UPDATES = [/\.update\(\s*publishers\s*\)\s*\.set\(\{(.*?)\}\)/gs, /update\s+publishers\s+set\s+(.*?)[`'"]/gis];
/** A slug, a display name, or an object whose fields the source does not show here. */
const NAMES = /\bslug\b|\bdisplayName\b|\bdisplay_name\b|\.\.\./;

const sources = readdirSync(SOURCE_DIR, { recursive: true, encoding: 'utf8' })
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  .map((name) => join(SOURCE_DIR, name));

test('only publishers/names.ts changes what a Publisher is called, so no new name misses the catalogs', () => {
  const writers = sources.filter((file) => {
    const text = readFileSync(file, 'utf8');
    return UPDATES.some((update) => [...text.matchAll(update)].some(([, set]) => NAMES.test(set!)));
  });
  expect(writers.map((file) => relative(SOURCE_DIR, file))).toEqual(['publishers/names.ts']);
});
