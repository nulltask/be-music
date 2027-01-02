import { expect, test } from 'vite-plus/test';
import { groupProfileLinks, socialServiceOf } from './social-links.ts';

test.each([
  ['https://x.com/player', 'X'],
  ['https://twitter.com/player', 'X'],
  ['https://WWW.Instagram.com/player/', 'Instagram'],
  ['https://bsky.app/profile/player.example', 'Bluesky'],
  ['https://m.youtube.com/@player', 'YouTube'],
  ['https://music.youtube.com/channel/1', 'YouTube Music'],
  ['https://www.nicovideo.jp/user/1', 'niconico'],
  ['https://player.bandcamp.com/album/a', 'Bandcamp'],
  ['https://music.apple.com/jp/artist/1', 'Apple Music'],
  ['https://mstdn.jp/@player', 'Mastodon'],
  ['https://misskey.io/@player', 'Misskey'],
  ['https://osu.ppy.sh/users/1', 'osu!'],
])('finds the service of %s', (link, name) => {
  const service = socialServiceOf(link);
  expect(service?.name).toBe(name);
  expect(service?.svg).toMatch(/^<svg [^>]*fill="currentColor"><path d="[^"]+"\/><\/svg>$/);
});

test.each([
  'https://example.org/',
  // Look-alikes that only contain a service's domain.
  'https://notx.com/player',
  'https://x.com.example.org/player',
  'https://example.org/x.com/player',
  'https://example.org/?url=https://x.com/player',
  // Another product on a listed service's parent domain.
  'https://www.apple.com/',
  'https://[::1]/',
])('leaves %s a plain link', (link) => {
  expect(socialServiceOf(link)).toBeUndefined();
});

test('splits the links into logos and plain links, each in the order entered', () => {
  const { social, others } = groupProfileLinks([
    'https://example.org/b',
    'https://youtu.be/1',
    'https://example.org/a',
    'https://x.com/player?a=1',
  ]);
  expect(social.map(({ href, label }) => [href, label])).toEqual([
    ['https://youtu.be/1', 'YouTube: youtu.be/1'],
    ['https://x.com/player?a=1', 'X: x.com/player?a=1'],
  ]);
  expect(others).toEqual([
    { href: 'https://example.org/b', text: 'example.org/b' },
    { href: 'https://example.org/a', text: 'example.org/a' },
  ]);
});
