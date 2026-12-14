import { describe, expect, test } from 'vite-plus/test';
import { homeHref, isHomeOf } from './upload-dock.ts';

describe('isHomeOf', () => {
  test('finds a single upload on its draft page, wherever it started', () => {
    const home = { draftId: 'd1', path: '/registrations' };
    expect(isHomeOf(home, { draftId: 'd1', path: '/drafts/d1' })).toBe(true);
    expect(isHomeOf(home, { draftId: 'd2', path: '/drafts/d2' })).toBe(false);
    expect(isHomeOf(home, { draftId: '', path: '/registrations' })).toBe(false);
  });

  test('finds an upload without a single draft on the page it started on', () => {
    const home = { draftId: '', path: '/packages/p1/edit' };
    expect(isHomeOf(home, { draftId: '', path: '/packages/p1/edit' })).toBe(true);
    expect(isHomeOf(home, { draftId: '', path: '/registrations' })).toBe(false);
    expect(isHomeOf(home, { draftId: 'd1', path: '/packages/p1/edit' })).toBe(false);
  });
});

describe('homeHref', () => {
  test("links a draft's upload to its draft page, any other to the page it started on", () => {
    expect(homeHref({ draftId: 'd1', path: '/registrations' })).toBe('/drafts/d1');
    expect(homeHref({ draftId: '', path: '/registrations' })).toBe('/registrations');
  });
});
