import { renderHTML } from '@be-music/service-web-theme/server';
import { describe, expect, test } from 'vite-plus/test';
import type { QueuedReport } from '../moderation/moderation.ts';
import type { DraftQuotaView } from '../drafts/quotas.ts';
import { adminBody, dismissEffect, type AdminPageInput } from './admin-pages.ts';

const release = {
  id: 'release-1',
  distributionId: 'distribution-1',
  revision: 3,
  state: 'published',
  held: false,
  title: 'Glass Garden',
  manifestURL: '/manifest',
};
const report = (change: Partial<QueuedReport> = {}): QueuedReport => ({
  id: 'report-1',
  category: 'rights',
  status: 'open',
  createdAt: '2026-12-07T00:00:00.000Z',
  reporterSub: 'reporter-1',
  details: 'Mine.',
  name: null,
  contact: null,
  work: null,
  basis: null,
  holding: false,
  release,
  publisher: { id: 'p', kind: 'artist', slug: 'few', name: 'FEW' },
  trackPage: { href: '/artists/few/tracks/t' },
  otherHolds: 0,
  ...change,
});
const read = (input: Partial<AdminPageInput> = {}) =>
  renderHTML(
    adminBody('en', { queue: { reports: [report()], open: 1 }, intake: { paused: false }, quotas: [], ...input }),
  );

const quota = (change: Partial<DraftQuotaView> = {}): DraftQuotaView => ({
  accountSub: 'sub-few',
  artist: { slug: 'few', displayName: 'FEW' },
  limit: 1500,
  started: 12,
  updatedAt: '2026-12-07T00:00:00.000Z',
  updatedBySub: 'mod',
  ...change,
});

describe('registration limits', () => {
  /** One dialog of the page, by its ID. */
  const dialog = (page: string, id: string) => new RegExp(`<dialog[^>]*id="${id}"[^]*?</dialog>`).exec(page)![0];
  const chosen = (form: string) =>
    [...form.matchAll(/<input[^>]*type="radio"[^>]*>/g)]
      .filter(([input]) => /\schecked/.test(input))
      .map(([input]) => /value="(\w+)"/.exec(input)![1]);

  test('lists each limit with what was started, or that there is none', () => {
    expect(read()).toContain('No user has a limit of their own.');
    const page = read({ quotas: [quota(), quota({ accountSub: 'sub-gone', artist: null, limit: null })] });
    expect(page).toContain('1,500 in 24 hours');
    expect(page).toContain('12 started in the last 24 hours');
    expect(page).toContain('FEW (@few)');
    expect(chosen(dialog(page, 'quota-sub-few'))).toEqual(['limit']);
    expect(dialog(page, 'quota-sub-few')).toContain('value="1500"');
    // An Account without an Artist is named by its ID.
    expect(dialog(page, 'quota-sub-gone')).toContain('sub-gone');
    expect(chosen(dialog(page, 'quota-sub-gone'))).toEqual(['unlimited']);
  });

  test('offers the standard limit only to those who have another', () => {
    const page = read({ quotas: [quota()] });
    expect(dialog(page, 'quota-sub-few')).toContain('value="default"');
    expect(dialog(page, 'quota-dialog')).not.toContain('value="default"');
  });

  test('opens the refused form again with what was typed', () => {
    const typed = { artist: 'nobody', mode: 'limit', limit: '0' } as const;
    const unknown = read({ quotas: [quota()], quotaError: { reason: 'unknown', ...typed } });
    expect(dialog(unknown, 'quota-dialog')).toMatch(/data-open-on-load[^]*value="nobody"[^]*No user has this username/);
    expect(dialog(unknown, 'quota-sub-few')).not.toContain('data-open-on-load');
    const number = read({ quotas: [quota()], quotaError: { reason: 'limit', accountSub: 'sub-few', ...typed } });
    expect(dialog(number, 'quota-sub-few')).toMatch(/data-open-on-load[^]*value="0"[^]*from 1 to 100,000/);
    expect(dialog(number, 'quota-dialog')).not.toContain('data-open-on-load');
  });
});

describe('dismissEffect', () => {
  const held = { ...release, held: true };
  test('says whether distribution resumes, as the decision leaves it', () => {
    expect(dismissEffect(report())).toBe('unchanged');
    expect(dismissEffect(report({ release: held }))).toBe('resumes');
    expect(dismissEffect(report({ release: held, otherHolds: 1 }))).toBe('staysHeld');
    expect(dismissEffect(report({ release: { ...held, state: 'yanked' } }))).toBe('unchanged');
  });
});

describe('the moderators’ page', () => {
  test('sends no decision before a dialog, and takes down only once confirmed', () => {
    const page = read();
    const [before] = page.split('id="hold-report-1"') as [string, string];
    expect(before).not.toContain('<form');
    const [, after] = page.split('id="take-down-report-1"') as [string, string];
    expect(after).toContain('Revision 3 will stop being public');
    expect(after).toMatch(/data-destructive-form[^]*?value="takedown"[^]*?name="confirm"[^]*?required/);
    // The script enables the button inside the form, so one outside it would never be enabled (client/forms.ts).
    expect(/<form[^>]*data-destructive-form[^]*?<\/form>/.exec(after)?.[0]).toMatch(/disabled[^>]*data-confirm-action/);
  });

  test('offers a hold only for a published Release that is not held yet', () => {
    const page = read();
    expect(page).toMatch(/id="hold-report-1"[^]*?Revision 3 will stop being served[^]*?value="hold"/);
    for (const change of [{ held: true }, { state: 'yanked' }]) {
      const other = read({ queue: { reports: [report({ release: { ...release, ...change } })], open: 1 } });
      expect(other).not.toContain('hold-report-1');
      expect(other).toContain('take-down-report-1');
    }
  });

  test('folds the IDs and names the kind of report in words', () => {
    const [shown, folded] = read().split('data-report-technical') as [string, string];
    expect(shown).not.toContain('reporter-1');
    expect(shown).not.toContain('>rights<');
    expect(folded).toContain('reporter-1');
  });

  test('links the track page, or says why there is none', () => {
    expect(read()).toContain('href="/artists/few/tracks/t"');
    const held = report({ trackPage: { href: null, because: 'held' } });
    const page = read({ queue: { reports: [held], open: 1 } });
    expect(page).toContain('The track page is closed while distribution is on hold.');
    expect(page).not.toContain('Open track page');
  });

  test('says when it shows only the oldest reports', () => {
    expect(read()).not.toContain('oldest');
    const page = read({ queue: { reports: [report()], open: 120 } });
    expect(page).toContain('120 open');
    expect(page).toContain('Showing the 1 oldest');
  });

  test('offers to resume a paused intake, with its reason', () => {
    const page = read({ intake: { paused: true, reason: 'maintenance', updatedAt: '2026-12-07T00:00:00.000Z' } });
    expect(page).toContain('Reason: maintenance');
    expect(page).toContain('name="paused" value="false"');
    expect(page).not.toContain('name="reason"');
  });
});
