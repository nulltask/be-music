import { renderHTML } from '@be-music/service-web-theme/server';
import { describe, expect, test } from 'vite-plus/test';
import { Problem } from '../http/problem.ts';
import { problemBody, type ProblemPageInput } from './problem-page.ts';
import { signInBody, signInHeading } from './sign-in-page.ts';

const read = (problem: Problem, input: Partial<ProblemPageInput> = {}) =>
  renderHTML(
    problemBody('en', {
      problem,
      requestId: 'request-1',
      path: '/tracks?q=x',
      signedIn: true,
      scripted: true,
      ...input,
    }),
  );
/** The links above the technical details, as `href label`. */
const steps = (page: string) =>
  [...page.split('<details')[0]!.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([^<]*)/g)].map(
    (m) => `${m[1]} ${m[2]!.trim()}`,
  );

describe('what a problem page offers next', () => {
  const missing = new Problem(404, 'not-found', 'No such page.');
  const broken = new Problem(500, 'internal', 'Something went wrong.');

  test('the top page, or Studio from a page of Studio', () => {
    expect(steps(read(missing))).toEqual(['/ Go to the top page']);
    expect(steps(read(missing, { path: '/drafts/x' }))).toEqual(['/studio Go to Studio']);
  });

  test('also a sign-in that returns, to a visitor who may lack access', () => {
    expect(steps(read(missing, { signedIn: false }))).toEqual([
      '/ Go to the top page',
      '/api/auth/sign-in?returnTo=%2Ftracks%3Fq%3Dx Sign in',
    ]);
  });

  test('a reload of a page that failed, and never of a form', () => {
    expect(steps(read(broken))).toEqual(['/tracks?q=x Reload']);
    expect(steps(read(broken, { path: undefined, sentFrom: '/settings' }))).toEqual([
      '/settings Back to the previous page',
    ]);
    expect(steps(read(broken, { path: undefined }))).toEqual(['/ Go to the top page']);
  });

  test('the account settings to a guest', () => {
    const page = read(new Problem(403, 'account-required', 'A guest.'), { path: undefined });
    expect(steps(page)).toEqual(['/api/auth/manage Open account settings']);
  });
});

test('a problem page folds the detail, the code and the request ID', () => {
  const problem = new Problem(400, 'invalid-body', 'The API detail.', [{ path: 'title', message: 'Empty' }]);
  const [shown, folded] = read(problem).split('<details') as [string, string];
  for (const technical of ['The API detail.', 'Empty', 'invalid-body</code>', 'request-1']) {
    expect(shown).not.toContain(technical);
    expect(folded).toContain(technical);
  }
  expect(folded).toMatch(/^[^>]*data-problem-detail/);
  expect(folded).toContain('data-copy="request-1"');
  expect(read(problem, { scripted: false })).not.toContain('data-copy');
});

describe('the sign-in page', () => {
  test('signs in and returns, or leads a guest to the account settings', () => {
    expect(steps(renderHTML(signInBody('en', false, '/studio')))).toEqual([
      '/api/auth/sign-in?returnTo=%2Fstudio Sign in',
    ]);
    expect(steps(renderHTML(signInBody('en', true, '/studio')))).toEqual(['/api/auth/manage Open account settings']);
  });

  test('keeps the heading of a page that has its own', () => {
    const text = { heading: 'Report this track', lead: 'a', guestLead: 'b' };
    expect(signInHeading('en', true, text)).toBe('Report this track');
    expect(signInHeading('en', true)).toBe('Set up your account first');
  });
});
