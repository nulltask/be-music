import { renderHTML } from '@be-music/service-web-theme/server';
import { describe, expect, test } from 'vite-plus/test';
import type { ScanChart, ScanIssue, ScanReport } from '../scan/analyze.ts';
import { draftBody, registrationNeeded, type DraftPageInput } from './draft-pages.ts';
import { excludedCharts, FILES_DIALOG_ID, fileProblems, missingNames } from './file-problems.ts';
import { fileText } from './file-text.ts';
import { pageText } from './text.ts';

const text = (page: string) =>
  page
    .replaceAll(/<!--.*?-->/gs, '')
    .replaceAll(/<[^>]*>/g, ' ')
    .replaceAll('&#39;', "'")
    .replaceAll(/\s+/g, ' ')
    .trim();

const chart = (path: string, missingAudio: string[] = []) =>
  ({
    path,
    title: path.replace(/\.\w+$/, ''),
    mode: '7k',
    bpm: 140,
    md5: 'm',
    chartFingerprint: 'f',
    missingAudio,
    missingImages: [],
    resolutionComplete: missingAudio.length === 0,
  }) as unknown as ScanChart;

const issue = (code: ScanIssue['code'], severity: ScanIssue['severity'] = 'error', path = '') =>
  ({ code, severity, path, message: 'The detail.' }) satisfies ScanIssue;

const reportOf = (charts: ScanChart[], issues: ScanIssue[] = []) =>
  ({
    charts,
    issues,
    summary: { files: 1, bytes: 1, charts: charts.length, errors: 0, warnings: 0 },
  }) as unknown as ScanReport;

const input = (state: string, report: ScanReport | null, more: object = {}) =>
  ({
    draft: {
      id: 'd',
      state,
      generation: 1,
      publisher: { kind: 'artist', displayName: 'Haru', slug: 'haru' },
      package: null,
      distributionId: null,
      archivedAt: null,
      rights: { declaration: null, missingUses: [], termsVersion: '2027-01-01' },
      config: { rights: { webPlayback: true } },
    },
    uploads: [],
    job: null,
    report,
    prepared: null,
    release: null,
    mayPublish: true,
    ...more,
  }) as unknown as DraftPageInput;

const page = (locale: 'en' | 'ja', from: DraftPageInput) => renderHTML(draftBody(locale, from).body);

const silent = reportOf([chart('rain.bms', ['vocal.wav'])], [issue('no-playable-charts')]);
const partial = reportOf([chart('a.bms'), chart('b.bms'), chart('c.bms', ['vocal.wav'])]);

describe('fileProblems', () => {
  test('blocks a draft without a playable chart, and one scanned before that was an error', () => {
    expect(fileProblems('NEEDS_FIX', silent)?.kind).toBe('blocked');
    expect(fileProblems('FAILED', reportOf([chart('rain.bms', ['vocal.wav'])]))?.kind).toBe('blocked');
    expect(fileProblems('NEEDS_FIX', reportOf([], [issue('no-charts')]))?.kind).toBe('blocked');
  });

  test('lets a draft go on without the charts that miss sounds', () => {
    expect(fileProblems('SCANNED', partial)).toMatchObject({ kind: 'partial', charts: 3 });
    expect(fileProblems('SCANNED', partial)?.silent.map(({ path }) => path)).toEqual(['c.bms']);
  });

  test('offers to accept missing sounds unless another error needs its files fixed', () => {
    expect(fileProblems('NEEDS_FIX', silent)?.acceptable).toBe(true);
    expect(fileProblems('SCANNED', partial)?.acceptable).toBe(true);
    const unreadable = reportOf([...silent.charts], [...silent.issues, issue('chart-unreadable', 'error', 'x.bms')]);
    expect(fileProblems('NEEDS_FIX', unreadable)).toMatchObject({ kind: 'blocked', acceptable: false });
    expect(fileProblems('NEEDS_FIX', unreadable, true)?.kind).toBe('blocked');
    expect(fileProblems('SCANNED', silent, true)).toMatchObject({ kind: 'accepted', acceptable: false });
    expect(fileProblems('SCANNED', reportOf([chart('a.bms')]), true)).toBeUndefined();
  });

  test('finds nothing in whole files, without a report, or while a job or a new upload holds the files', () => {
    expect(fileProblems('SCANNED', reportOf([chart('a.bms')], [issue('missing-image', 'warning')]))).toBeUndefined();
    expect(fileProblems('NEEDS_FIX', null)).toBeUndefined();
    for (const state of ['UPLOADING', 'SCANNING', 'PREPARING', 'PUBLISHED'] as const) {
      expect(fileProblems(state, silent)).toBeUndefined();
    }
  });
});

describe('the draft page', () => {
  for (const locale of ['en', 'ja'] as const) {
    const t = fileText(locale);

    test(`names the missing files before the progress and offers to replace files (${locale})`, () => {
      const html = page(locale, input('NEEDS_FIX', silent));
      const problems = html.slice(html.indexOf('id="file-problems"'), html.indexOf('id="progress"'));
      expect(html.indexOf('id="file-problems"')).toBeLessThan(html.indexOf('id="progress"'));
      expect(text(problems)).toContain(t.noSound);
      expect(text(problems)).toContain(`${t.missing} vocal.wav`);
      expect(problems).toContain(`data-dialog-open="${FILES_DIALOG_ID}"`);
      expect(html).toMatch(new RegExp(`<dialog[^>]*id="${FILES_DIALOG_ID}"[^]*?data-upload\\b[^]*?data-draft-id="d"`));
      expect(html.match(/data-upload-picker/g)).toHaveLength(1);
    });

    test(`tells in the registration which charts are left out (${locale})`, () => {
      const html = page(locale, input('SCANNED', partial));
      const dialog = html.slice(html.indexOf('id="settings-dialog"'));
      expect(dialog).toMatch(/data-information-panel[^]*data-excluded-note/);
      expect(text(dialog).split(t.partial(1, 3))).toHaveLength(3);
      expect(registrationNeeded(input('SCANNED', partial))).toBe(true);
    });

    test(`does not offer to prepare files that cannot be delivered again (${locale})`, () => {
      const job = { id: 'j', kind: 'prepare', generation: 1, state: 'failed', progress: {} };
      const legacy = input('FAILED', reportOf([chart('rain.bms', ['vocal.wav'])]), { job });
      expect(page(locale, legacy)).not.toContain('/jobs/j/retry');
      expect(registrationNeeded(input('SCANNED', reportOf([chart('rain.bms', ['vocal.wav'])])))).toBe(false);
    });

    test(`offers to ignore the missing sounds, and goes on once they are (${locale})`, () => {
      const blocked = page(locale, input('NEEDS_FIX', silent));
      expect(blocked).toContain('action="/drafts/d/accept-missing-sounds"');
      expect(text(blocked)).toContain(t.accept);
      const from = input('SCANNED', {
        ...silent,
        issues: [...silent.issues, issue('missing-audio', 'warning', 'rain.bms')],
      });
      const accepted = { ...from, draft: { ...from.draft, config: { missingSoundsAccepted: true as const } } };
      const html = page(locale, accepted);
      expect(html).not.toContain('accept-missing-sounds');
      expect(text(html)).toContain(t.accepted(1));
      expect(text(html)).toContain(pageText(locale).missingAudioAccepted);
      expect(text(html)).not.toContain(pageText(locale).issueCodes['no-playable-charts']);
      expect(registrationNeeded(accepted)).toBe(true);
    });

    test(`offers both to try again and to replace files after another failure (${locale})`, () => {
      const job = { id: 'j', kind: 'prepare', generation: 1, state: 'failed', progress: {} };
      const html = page(locale, input('FAILED', reportOf([chart('a.bms')]), { job }));
      expect(html).toContain('/jobs/j/retry');
      expect(html).toContain(`data-dialog-open="${FILES_DIALOG_ID}"`);
      expect(html).toContain(`id="${FILES_DIALOG_ID}"`);
      expect(text(html)).toContain(t.failedHint);
    });

    test(`waits for the review of the registration, not for the preparation (${locale})`, () => {
      const html = page(locale, input('SCANNED', reportOf([chart('a.bms')])));
      const words = pageText(locale);
      expect(text(html)).toContain(words.myTracks.review);
      expect(text(html)).toContain(words.prepare.reviewLead);
      expect(text(html)).not.toContain(words.prepare.needsRights);
      expect(html).toMatch(/data-step="prepare"\s+data-step-state="waiting"/);
      expect(html).not.toContain('id="file-problems"');
    });
  }

  test('still asks for the playback permission once the registration was sent without it', () => {
    const from = input('SCANNED', reportOf([chart('a.bms')]));
    const draft = {
      ...from.draft,
      rights: { ...from.draft.rights, declaration: { role: 'author', declaredAt: 0, termsVersion: '2027-01-01' } },
    };
    draft.rights.missingUses = ['webPlayback'];
    const html = text(page('en', { ...from, draft } as unknown as DraftPageInput));
    expect(html).toContain(pageText('en').prepare.needsRights);
    expect(html).not.toContain(pageText('en').prepare.reviewLead);
  });

  test('says a draft without charts needs one', () => {
    const html = text(page('ja', input('NEEDS_FIX', reportOf([], [issue('no-charts')]))));
    expect(html).toContain('公開するには、ファイルの修正が必要です 譜面が見つかりません。');
    expect(html).toContain(fileText('ja').noChartsHint);
  });
});

test('folds a long list of missing files', () => {
  const html = renderHTML(
    missingNames(
      'ja',
      Array.from({ length: 7 }, (_, index) => `${index}.wav`),
    ),
  );
  expect(text(html.split('<details')[0]!)).toBe('足りないファイル: 0.wav , 1.wav , 2.wav , 3.wav , 4.wav');
  expect(text(html)).toContain('ほか 2 ファイル 5.wav , 6.wav');
});

test('lists the charts a published release left out', () => {
  expect(text(renderHTML(excludedCharts('ja', [{ path: 'c.bms' }], partial)))).toContain(
    `配信していない譜面 ${fileText('ja').excludedLead} c c.bms`,
  );
});
