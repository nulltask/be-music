import { expect, test } from 'vite-plus/test';
import { limitClassOf } from './rate-limit.ts';

test.each([
  ['POST', '/studio/transfers', 'publish'],
  ['GET', '/studio/transfers', undefined],
  ['POST', '/studio/transfers/decisions', undefined],
  ['POST', '/v0/packages/p/publish', 'publish'],
])('counts %s %s as %s', (method, path, limit) => {
  expect(limitClassOf(method, path)).toBe(limit);
});
