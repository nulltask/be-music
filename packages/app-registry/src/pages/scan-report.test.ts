import { renderHTML } from '@be-music/service-web-theme/server';
import { describe, expect, test } from 'vite-plus/test';
import type { ScanReport } from '../scan/analyze.ts';
import type { SameWork } from '../scoreboard/chartsets.ts';
import { reportBody } from './scan-report.ts';
import { pageText } from './text.ts';

const report = {
  summary: { files: 1, charts: 0, errors: 0, warnings: 0 },
  issues: [],
  charts: [],
} as unknown as ScanReport;
const work: SameWork = {
  chartset: { id: '91', title: 'Northern Lights' },
  tracks: [{ title: 'Another Light', artist: 'Haru', publisher: 'Sora', href: '/artists/sora/tracks/1' }],
};
const origin = 'https://scoreboard.example.test/';

/** The report as the page serves it, without the template's marker comments. */
const render = (locale: 'en' | 'ja', shown: SameWork | undefined, published: boolean, scoreboard?: string) =>
  renderHTML(reportBody(pageText(locale), report, scoreboard, shown, published)).replaceAll(/<!--.*?-->/gs, '');

describe('the same work note', () => {
  for (const locale of ['en', 'ja'] as const) {
    const t = pageText(locale).sameWork;

    test(`asks only an unpublished registration to check for a duplicate (${locale})`, () => {
      const text = (published: boolean) => render(locale, work, published, origin).replaceAll('&#39;', "'");
      expect(text(false)).toContain(t.check);
      expect(text(false)).not.toContain(t.others);
      expect(text(true)).toContain(t.others);
      expect(text(true)).not.toContain(t.check);
      expect(text(true)).toContain('Haru · Sora');
      expect(text(true)).toContain(`href="${origin}chartsets/91"`);
    });

    test(`names the work alone when no other track is listed (${locale})`, () => {
      const page = render(locale, { ...work, tracks: [] }, false);
      expect(page).toContain(`${t.filed[0]}Northern Lights${t.filed[1]}`);
      expect(page).not.toContain(t.heading);
      expect(page).not.toContain('<li class="grid');
    });
  }

  test('is left out when the Scoreboard knows no work', () => {
    expect(render('en', undefined, false, origin)).not.toContain('data-same-work');
  });
});
