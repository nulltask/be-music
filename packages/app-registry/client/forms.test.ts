import { expect, it } from 'vite-plus/test';
import { postsWithSession } from './forms.ts';

const ORIGIN = 'https://registry.example';

it('holds the posts to the Registry’s own pages', () => {
  for (const action of ['/courses/1/draft', 'https://registry.example/drafts', '']) {
    expect(postsWithSession({ method: 'post', action }, ORIGIN)).toBe(true);
  }
  expect(postsWithSession({ method: 'POST', action: '/tables' }, ORIGIN)).toBe(true);
});

it('lets through reads, the sign-in and sign-out routes, and posts to another origin', () => {
  expect(postsWithSession({ method: 'get', action: '/courses' }, ORIGIN)).toBe(false);
  expect(postsWithSession({ method: 'dialog', action: '' }, ORIGIN)).toBe(false);
  expect(postsWithSession({ method: 'post', action: '/api/auth/sign-out?returnTo=/' }, ORIGIN)).toBe(false);
  expect(postsWithSession({ method: 'post', action: 'https://play.be-music.app/' }, ORIGIN)).toBe(false);
});
