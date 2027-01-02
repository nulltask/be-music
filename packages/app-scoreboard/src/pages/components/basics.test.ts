import { describe, expect, test } from 'vite-plus/test';
import { playerAppHref, playerHref, watchCourseReplayHref, watchReplayHref } from './basics.ts';

describe('playerAppHref', () => {
  test('points at the player of the same environment', () => {
    expect(playerAppHref('https://scoreboard.be-music.app/charts/x')).toBe('https://play.be-music.app/');
    expect(playerAppHref('https://scoreboard.preview.be-music.app/')).toBe('https://play.preview.be-music.app/');
  });

  test('falls back to the production player elsewhere', () => {
    expect(playerAppHref('http://localhost:8787/')).toBe('https://play.be-music.app/');
  });
});

describe('playerHref', () => {
  test('links a player page at the root', () => {
    expect(playerHref('a b')).toBe('/players/a%20b');
  });
});

test('a replay link opens the player on the score', () => {
  expect(watchReplayHref('https://play.be-music.app/', 'a-1')).toBe('https://play.be-music.app/?replay=a-1');
  expect(watchReplayHref('https://play.someone.workers.dev', 'a&b')).toBe(
    'https://play.someone.workers.dev/?replay=a%26b',
  );
});

test('a course replay link opens the player on the run', () => {
  expect(watchCourseReplayHref('https://play.be-music.app/', 'a&b')).toBe(
    'https://play.be-music.app/?course-replay=a%26b',
  );
});
