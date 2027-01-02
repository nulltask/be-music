import { describe, expect, test } from 'vite-plus/test';
import { IMAGES } from './images.generated.ts';
import { INTRODUCTION_COPY } from './introduction-copy.ts';
import { renderIntroduction as renderPage } from './introduction.ts';

const links = {
  play: 'https://play.be-music.app/',
  scoreboard: 'https://scoreboard.be-music.app/',
  registry: 'https://registry.be-music.app/',
  donate: 'https://donate.be-music.app/',
};

const renderIntroduction = (input: Partial<Parameters<typeof renderPage>[0]> = {}) =>
  renderPage({ account: undefined, locale: 'en', requestURL: 'https://be-music.app/', links, ...input })
    .replace(/\s+/g, ' ')
    .replace(/>\s+/g, '>')
    .replace(/\s+([<>])/g, '$1');

const mainOf = (html: string) => html.slice(html.indexOf('<main'), html.indexOf('</main>'));

describe('renderIntroduction', () => {
  test.each(['ja', 'en'] as const)('shows both lines of the introduction and the cost in %s', (locale) => {
    const main = mainOf(renderIntroduction({ locale }));
    const { heading, lead, cost } = INTRODUCTION_COPY[locale];
    expect(main).toContain(`>${heading}</h1>`);
    expect(main).toContain(`${lead[0]}<br />${lead[1]}`);
    expect(main).toContain(cost);
  });

  test('introduces each service with a link to it', () => {
    const main = mainOf(renderIntroduction());
    for (const [name, href] of [
      ['Play', links.play],
      ['Scoreboard', links.scoreboard],
      ['Registry', links.registry],
    ]) {
      const section = main.slice(main.indexOf(`id="${name!.toLowerCase()}-heading">${name}</h2>`));
      expect(section.slice(0, section.indexOf('</a>')), name).toContain(`href="${href}"`);
    }
    expect(main.match(/<a class="btn[^"]*"[^>]*><svg aria-hidden="true"/g)).toHaveLength(8);
    expect(main.match(/<h1/g)).toHaveLength(1);
  });

  test.each([
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'macos'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'windows'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Mobile/15E148', 'mobile'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 'mobile'],
    ['Mozilla/5.0 (Linux; Android 14)', 'mobile'],
    ['Mozilla/5.0 (X11; Linux x86_64)', 'generic'],
    ['', 'generic'],
  ])('frames all three screenshots for %s', (userAgent, platform) => {
    const main = mainOf(renderIntroduction({ userAgent }));
    expect(main.split(`data-browser-frame="${platform}"`)).toHaveLength(4);
    for (const service of ['play', 'scoreboard', 'registry']) {
      expect(main).toContain(`>${service}.be-music.app</span>`);
    }
    expect(main.includes('bg-[#ff5f57]')).toBe(platform === 'macos');
    expect(main.includes('viewBox="0 0 56 12"')).toBe(platform === 'windows');
  });

  test('shows the screenshot of Play in its section', () => {
    const main = mainOf(renderIntroduction());
    const section = main.slice(main.indexOf('aria-labelledby="play-heading"'));
    expect(section.slice(0, section.indexOf('</section>'))).toContain(`src="${IMAGES.play960.path}"`);
    expect(main.split(`src="${IMAGES.play960.path}"`)).toHaveLength(2);
  });

  test('shows three more screens of each service between its main screenshot and its description', () => {
    for (const locale of ['ja', 'en'] as const) {
      const main = mainOf(renderIntroduction({ locale }));
      for (const service of ['play', 'scoreboard', 'registry'] as const) {
        const start = main.indexOf(`aria-labelledby="${service}-heading"`);
        const section = main.slice(start, main.indexOf('</section>', start));
        const more = section.slice(section.indexOf('data-more-screenshots'), section.indexOf('<dl'));
        expect(section.indexOf('data-browser-frame')).toBeLessThan(section.indexOf('data-more-screenshots'));
        // Each is there twice: small, and enlarged in the popover its button opens.
        expect(more.match(/<img/g)).toHaveLength(6);
        const popovers = [...more.matchAll(/ id="([^"]+-enlarged)"/g)].map(([, id]) => id);
        expect(new Set(popovers).size).toBe(3);
        expect(more.split(`<span class="sr-only">${INTRODUCTION_COPY[locale].enlarged.open}</span>`)).toHaveLength(4);
        expect(more.split(`aria-label="${INTRODUCTION_COPY[locale].enlarged.close}"`)).toHaveLength(4);
        for (const id of popovers) expect(more.split(`popovertarget="${id}"`)).toHaveLength(3);
        // The buttons beside an enlarged screenshot lead around the three of this service.
        const targets = (direction: string) =>
          [...more.matchAll(new RegExp(`data-enlarged-step="${direction}" data-enlarged-target="([^"]+)"`, 'g'))].map(
            ([, id]) => id,
          );
        expect(targets('next')).toEqual([popovers[1], popovers[2], popovers[0]]);
        expect(targets('previous')).toEqual([popovers[2], popovers[0], popovers[1]]);
        expect(new Set(INTRODUCTION_COPY[locale].services[service].moreAlts).size).toBe(3);
        expect(more.match(/ loading="lazy"/g)).toHaveLength(6);
      }
      expect(main).toContain(`src="${IMAGES[`play-select-${locale}`].path}"`);
      expect(main).toContain(`src="${IMAGES[`play-practice-${locale}`].path}"`);
      expect(main).toContain(`src="${IMAGES['play-result'].path}"`);
      expect(main).toContain(`src="${IMAGES['play-result-large'].path}"`);
    }
  });

  test('shows the pages of the services in the language of the reader, in both colour schemes and for both widths', () => {
    for (const locale of ['ja', 'en'] as const) {
      const main = mainOf(renderIntroduction({ locale }));
      const other = locale === 'ja' ? 'en' : 'ja';
      for (const page of [
        'scoreboard',
        'scoreboard-plays',
        'scoreboard-score',
        'scoreboard-player',
        'registry',
        'registry-tracks',
        'registry-package',
        'registry-register',
      ] as const) {
        const picture = main.slice(0, main.indexOf(`src="${IMAGES[`${page}-${locale}-light`].path}"`));
        const sources = picture.slice(picture.lastIndexOf('<picture>'));
        // The first source whose media matches wins, so the narrow screen's dark one comes first.
        expect(
          [...sources.matchAll(/<source srcset="([^"]+)" media="([^"]+)"/g)].map(([, ...source]) => source),
        ).toEqual([
          [IMAGES[`${page}-mobile-${locale}-dark`].path, '(max-width: 639.98px) and (prefers-color-scheme: dark)'],
          [IMAGES[`${page}-mobile-${locale}-light`].path, '(max-width: 639.98px)'],
          [IMAGES[`${page}-${locale}-dark`].path, '(prefers-color-scheme: dark)'],
        ]);
        expect(main).not.toContain(IMAGES[`${page}-${other}-light`].path);
        expect(main).not.toContain(IMAGES[`${page}-mobile-${other}-light`].path);
      }
    }
  });

  test.each(['ja', 'en'] as const)(
    'shows the submission condition below the three Scoreboard features in %s',
    (locale) => {
      const main = mainOf(renderIntroduction({ locale }));
      const start = main.indexOf('aria-labelledby="scoreboard-heading"');
      const section = main.slice(start, main.indexOf('</section>', start));
      expect(section.match(/<dt /g)).toHaveLength(3);
      expect(section.indexOf(INTRODUCTION_COPY[locale].services.scoreboard.submissionNote)).toBeGreaterThan(
        section.indexOf('</dl>'),
      );
    },
  );

  test('tells players and authors apart in the Registry section', () => {
    for (const locale of ['ja', 'en'] as const) {
      const main = mainOf(renderIntroduction({ locale }));
      const start = main.indexOf('aria-labelledby="registry-heading"');
      const section = main.slice(start, main.indexOf('</section>', start));
      const parts = section.split('<h3').slice(1);
      const { audiences } = INTRODUCTION_COPY[locale].services.registry;
      expect(parts).toHaveLength(audiences.length);
      for (const [index, { heading, items }] of audiences.entries()) {
        expect(parts[index]).toContain(`>${heading}</h3>`);
        const titles = [...parts[index]!.matchAll(/<dt[^>]*>([^<]*)<\/dt>/g)].map((match) => match[1]);
        expect(titles).toEqual(items.map(({ title }) => title));
      }
    }
  });

  test.each(['ja', 'en'] as const)('compares playing with and without an account in %s', (locale) => {
    const main = mainOf(renderIntroduction({ locale }));
    const start = main.indexOf('aria-labelledby="account-heading"');
    const section = main.slice(start, main.indexOf('</section>', start));
    const { account, signUp } = INTRODUCTION_COPY[locale];
    expect(section).toContain(account.title);
    for (const column of account.columns) expect(section).toContain(`scope="col">${column}</th>`);
    const rows = section.slice(section.indexOf('<tbody')).split('<tr').slice(1);
    expect(rows).toHaveLength(account.features.length);
    for (const [index, { label, withoutAccount }] of account.features.entries()) {
      expect(rows[index]).toContain(`scope="row">${label}</th>`);
      const cells = [...rows[index]!.matchAll(/class="sr-only">([^<]*)</g)].map((match) => match[1]);
      expect(cells).toEqual([withoutAccount ? account.available : account.unavailable, account.available]);
    }
    expect(section).toContain(account.text);
    expect(section).toContain('href="/sign-up"');
    expect(section).toContain(signUp);
  });

  test.each(['ja', 'en'] as const)('links to the issues and the source code in %s', (locale) => {
    const main = mainOf(renderIntroduction({ locale }));
    const { feedbackLink, sourceLink } = INTRODUCTION_COPY[locale];
    expect(main).toContain(`href="https://github.com/nulltask/be-music/issues">${feedbackLink}</a>`);
    expect(main).toContain(`href="https://github.com/nulltask/be-music">${sourceLink}</a>`);
  });

  test('offers sign-up to visitors and the Dashboard to a signed-in reader', () => {
    const visitor = renderIntroduction();
    expect(mainOf(visitor)).toMatch(/href="\/sign-up"><svg [^>]*><path [^>]*><\/path><\/svg>Sign up or sign in<\/a>/);
    expect(mainOf(visitor).match(/href="\/sign-up"/g)).toHaveLength(3);
    expect(visitor.slice(0, visitor.indexOf('</header>'))).toContain('href="/sign-in"');
    expect(mainOf(visitor)).not.toContain('href="/dashboard"');
    const reader = renderIntroduction({ account: { handle: 'alice', displayName: 'Alice', anonymous: false } });
    expect(mainOf(reader)).toMatch(/href="\/dashboard"><svg [^>]*><path [^>]*><\/path><\/svg>Open the Dashboard<\/a>/);
    expect(mainOf(reader)).not.toContain('href="/sign-up"');
    expect(mainOf(reader).match(/href="\/dashboard"/g)).toHaveLength(3);
    const menu = reader.slice(reader.indexOf('id="account-menu"'), reader.indexOf('</header>'));
    expect(menu.indexOf('href="/dashboard"')).toBeGreaterThan(0);
    expect(menu).toMatch(/players\/alice.*?artists\/alice.*?href="\/dashboard"/s);
  });

  test('is indexed on be-music.app only', () => {
    const noindex = '<meta name="robots" content="noindex" />';
    expect(renderIntroduction()).not.toContain(noindex);
    expect(renderIntroduction({ requestURL: 'https://preview.be-music.app/' })).toContain(noindex);
    expect(renderIntroduction({ requestURL: 'https://dashboard.someone.workers.dev/' })).toContain(noindex);
  });

  test('names the page of each language', () => {
    const html = renderIntroduction();
    expect(html).toContain('<link rel="canonical" href="https://be-music.app/" />');
    expect(html).toContain('hreflang="ja" href="https://be-music.app/?lang=ja"');
    expect(html).toContain('hreflang="en" href="https://be-music.app/?lang=en"');
    expect(html).toContain('hreflang="x-default" href="https://be-music.app/"');
    const japanese = renderIntroduction({ locale: 'ja', requestURL: 'https://be-music.app/?lang=ja&utm=x' });
    expect(japanese).toContain('<link rel="canonical" href="https://be-music.app/?lang=ja" />');
    expect(japanese).toContain(`<title>${INTRODUCTION_COPY.ja.title}</title>`);
  });

  test('shows Donate only where it is enabled', () => {
    expect(renderIntroduction()).not.toContain(links.donate);
    expect(renderIntroduction({ showDonateLink: true })).toContain(`href="${links.donate}">Donate</a>`);
  });
});

describe('INTRODUCTION_COPY', () => {
  test('has the same entries in both languages', () => {
    const shape = (value: unknown): unknown =>
      typeof value === 'object' && value !== null
        ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, shape(entry)]))
        : typeof value;
    expect(shape(INTRODUCTION_COPY.ja)).toEqual(shape(INTRODUCTION_COPY.en));
  });

  test('gives both audiences of the Registry the four items their shared rows have', () => {
    for (const { services } of Object.values(INTRODUCTION_COPY)) {
      expect(services.registry.audiences.map(({ items }) => items.length)).toEqual([4, 4]);
    }
  });
});
