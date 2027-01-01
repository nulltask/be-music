import { expect, test } from 'vite-plus/test';
import { parseProfileLinks } from './profile-links.ts';

test('preserves the order and spelling of HTTPS links and ignores blank lines', () => {
  expect(parseProfileLinks(' https://example.org/楽曲?a=1&b=2 \r\n\nhttps://example.com/#about ')).toEqual([
    'https://example.org/楽曲?a=1&b=2',
    'https://example.com/#about',
  ]);
  expect(parseProfileLinks(' \n ')).toEqual([]);
});

test('limits link count and each URL independently', () => {
  const url = 'https://example.org/'.padEnd(2048, 'x');
  const links = Array<string>(8).fill(url);
  expect(parseProfileLinks(links.join('\n'))).toEqual(links);
  expect(parseProfileLinks([...links, url].join('\n'))).toBe('tooMany');
  expect(parseProfileLinks(url + 'x')).toBe('invalid');
});

test.each([
  'http://example.com',
  'javascript:alert(1)',
  '/local',
  'https://',
  'https:///example.org',
  'https://name:pw@example.org',
  'https://example.org/ first',
  'https://[x]',
  'https://example.org\\x',
])('rejects %s', (link) => {
  expect(parseProfileLinks(link)).toBe('invalid');
});
