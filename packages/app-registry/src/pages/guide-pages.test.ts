import { html, renderHTML } from '@be-music/service-web-theme/server';
import { describe, expect, test } from 'vite-plus/test';
import { DEFAULT_ADD_ON_POLICY } from '../db/schema.ts';
import { browseText } from './browse-text.ts';
import { pictureOf } from './guide-figures.ts';
import { guideBody } from './guide-pages.ts';
import { registrationOptions } from './draft-pages.ts';
import { pageText } from './text.ts';

const guide = (locale: 'en' | 'ja', intakePaused = false) => renderHTML(guideBody(locale, { intakePaused }));

describe('the guide for authors', () => {
  test('has the same sections and items in both languages', () => {
    const shape = (locale: 'en' | 'ja') =>
      [...guide(locale).matchAll(/<(h[1-3]|dt|dd|li)\b/g)].map((match) => match[1]);
    expect(shape('ja')).toEqual(shape('en'));
    expect(shape('en').filter((tag) => tag === 'h2')).toHaveLength(6);
  });

  test('shows the screens as pictures that nothing can be done with', () => {
    for (const locale of ['en', 'ja'] as const) {
      const page = guide(locale);
      const pictures = [...page.matchAll(/<figure[^]*?<\/figure>/g)].map(([picture]) => picture);
      expect(pictures.map((picture) => /data-guide-figure="?(\w+)/.exec(picture)?.[1])).toEqual([
        'upload',
        'information',
        'track',
        'settings',
      ]);
      for (const picture of pictures) {
        expect(picture).toMatch(/<div[^>]*\sinert/);
        expect(picture).not.toMatch(/\s(?:href|id|name|action|hx-post|data-upload)=|<h[1-6]/);
      }
    }
  });

  test('links Studio only while it accepts new tracks', () => {
    expect(guide('en')).toContain('href="/studio"');
    expect(guide('en')).not.toContain('data-intake-paused');
    expect(guide('en', true)).not.toContain('href="/studio"');
    expect(guide('en', true)).toContain('data-intake-paused');
    expect(guide('en', true)).toContain('href="/terms"');
  });

  test('says that an upload agrees to the terms, and links them', () => {
    for (const locale of ['en', 'ja'] as const)
      expect(guide(locale)).toMatch(/<p[^>]*data-guide-agreement[^]*?href="\/terms"[^]*?<\/p>/);
  });

  test('states the limits the uploads are held to', () => {
    expect(guide('en')).toContain('up to 2 GB per track, and 512 MB per file');
    expect(guide('en')).toContain('up to 10,000 files and 200 charts');
  });

  // The guide names what a registration starts with; a changed default has to change it too.
  test('names the initial settings the registration form starts with', () => {
    const form = renderHTML(registrationOptions(pageText('ja'), 'ja'));
    const checked = (value: string) => new RegExp(`value="?${value}"?[^>]*\\schecked`).test(form);
    expect(checked('public')).toBe(true);
    expect(checked('originalDownload')).toBe(true);
    expect(checked('bemuseDistribution')).toBe(false);
    expect(checked('yes')).toBe(false);
    const initial = [...guide('ja').matchAll(/初期設定：([^<]+)</g)].map((match) => match[1]);
    expect(initial).toEqual([
      '公開',
      '許可する',
      '許可しない',
      browseText('ja').addOns.policies[DEFAULT_ADD_ON_POLICY],
      '許可しない',
    ]);
  });
});

test('a picture loses what a control does and keeps how it looks', () => {
  const picture = pictureOf(
    html`<h2 id="a" class="[&>span>svg]:size-9 form id name">
      <a class="btn" href="/x?a=1" data-variant="outline" data-library="add">Add</a>
      <input class="input" type="checkbox" name="uses" value="id name" checked />
    </h2>`,
  );
  expect(picture).toContain('<div class="[&>span>svg]:size-9 form id name">');
  expect(picture).toContain('<a class="btn" data-variant="outline">Add</a>');
  expect(picture).toMatch(/<input class="input" type="checkbox" value="id name" checked\s*\/?>/);
  expect(picture).toContain('</div>');
});
