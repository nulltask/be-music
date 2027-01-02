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
  renderHTML(reportBody(locale, report, scoreboard, shown, published)).replaceAll(/<!--.*?-->/gs, '');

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

test('lists the charts by key mode and level, whatever order their files are in', () => {
  const chart = (path: string, mode: string, level?: number) => ({ path, title: path, mode, level, bpm: 150, md5: '' });
  const charts = [
    chart('a.bme', '7', 11),
    chart('b.bme', '14', 5),
    chart('c.bms', '7'),
    chart('h.bms', '7', 8),
    chart('n.bms', '5', 9),
  ];
  const page = renderHTML(
    reportBody('en', { ...report, charts } as unknown as ScanReport, undefined, undefined, false),
  );
  const list = page.slice(page.indexOf('data-chart-list'));
  const places = ['n.bms', 'h.bms', 'a.bme', 'c.bms', 'b.bme'].map((path) => list.indexOf(path));
  expect(places.every((place) => place >= 0)).toBe(true);
  expect(places).toEqual([...places].sort((a, b) => a - b));
});

test('shows all three chart identifiers in technical information', () => {
  const chart = {
    path: 'song.bms',
    title: 'Song',
    mode: '7',
    bpm: 150,
    md5: 'a'.repeat(32),
    sha256: 'b'.repeat(64),
    chartFingerprint: `bmfp0:${'c'.repeat(64)}`,
  };
  const page = renderHTML(
    reportBody('en', { ...report, charts: [chart] } as unknown as ScanReport, origin, undefined, false),
  ).replaceAll(/<!--.*?-->/gs, '');
  const details = page.match(/<summary[^>]*>Technical information<\/summary>(.*?)<\/details>/s)?.[1];
  expect(details).toContain(`MD5 ${chart.md5}</code>`);
  expect(details).toContain(`SHA-256 ${chart.sha256}</code>`);
  expect(details).toContain(`Fingerprint ${chart.chartFingerprint}</code>`);
});
