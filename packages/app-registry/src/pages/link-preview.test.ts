import { html } from '@be-music/service-web-theme/server';
import { describe, expect, test } from 'vite-plus/test';
import { renderPage, type PageFrame } from './layout.ts';
import { previewDescription, previewFacts, type PublicPageMeta } from './link-preview.ts';

const ORIGIN = 'https://registry.be-music.app';
const head = (meta?: Partial<PublicPageMeta>, search = '', locale: PageFrame['locale'] = 'ja') =>
  renderPage(
    {
      locale,
      requestURL: `${ORIGIN}/tracks${search}`,
      ...(meta === undefined
        ? {}
        : { publicMeta: { origin: ORIGIN, path: '/tracks', description: 'A list.', listed: true, ...meta } }),
    },
    'Tracks',
    html``,
  ).split('</head>')[0]!;

describe('previewDescription', () => {
  test('keeps one line, and cuts a long text between characters', () => {
    expect(previewDescription('  a\n\n b\tc ')).toBe('a b c');
    expect(previewDescription('🎵'.repeat(200))).toBe('🎵'.repeat(200));
    expect(previewDescription('🎵'.repeat(201))).toBe(`${'🎵'.repeat(199)}…`);
  });
});

test('previewFacts leaves out what is missing', () => {
  expect(previewFacts(['Ann', null, ' ', undefined, '7KEY'])).toBe('Ann · 7KEY');
  expect(previewFacts([null])).toBe('');
});

describe('the head of a page', () => {
  test('keeps a page that does not say it is public out of search engines, without a preview', () => {
    expect(head()).toContain('<meta name="robots" content="noindex" />');
    expect(head()).not.toMatch(/og:|canonical|name="description"/);
  });

  test('lets search engines list a public page, and previews it', () => {
    const page = head({});
    expect(page).not.toContain('noindex');
    expect(page).toContain('<meta name="description" content="A list." />');
    expect(page).toContain('<meta property="og:title" content="Tracks · Be-Music Registry" />');
    expect(page).toContain(`<meta property="og:url" content="${ORIGIN}/tracks" />`);
    expect(page).toMatch(
      /og:image" content="https:\/\/registry\.be-music\.app\/assets\/link-preview\.[0-9a-f]{12}\.png"/,
    );
  });

  test('names one URL for the page, or one for each language asked for', () => {
    const canonical = (page: string) => /rel="canonical"\s+href="([^"]+)"/.exec(page)?.[1];
    expect(canonical(head({}, '?utm_source=x'))).toBe(`${ORIGIN}/tracks`);
    expect(canonical(head({}, '?lang=en', 'en'))).toBe(`${ORIGIN}/tracks?lang=en`);
  });

  test('previews an unlisted page and keeps it out of search engines', () => {
    const page = head({ listed: false });
    expect(page).toContain('<meta name="robots" content="noindex" />');
    expect(page).toContain('og:title');
    expect(page).not.toContain('canonical');
  });

  test('escapes what an author wrote, and leaves out an empty description', () => {
    expect(head({ description: '"><script>x</script>' })).not.toContain('<script>x');
    expect(head({ description: ' ' })).not.toContain('description');
  });
});
