import { describe, expect, test } from 'vite-plus/test';
import { linkPreviewMetaHTML } from './link-preview.ts';

const ID = '018bcfe5-6800-7000-8000-000000000020';
const ENV = {
  AUTH_ISSUER: 'https://be-music.example/api/auth',
  PUBLIC_ORIGIN: 'https://play.example',
  API_AUDIENCE: 'https://scoreboard.example/api',
  REGISTRY_ORIGIN: 'https://registry.example',
  PLAY_ENVIRONMENT: 'production',
};
const preview = (search: string, env = ENV) => {
  const html = linkPreviewMetaHTML(`https://play.example/${search}`, env);
  const content = (name: string) =>
    new RegExp(`="${name}" content="([^"]*)"`).exec(html)?.[1]?.replaceAll('&amp;', '&');
  return {
    image: content('og:image'),
    twitter: content('twitter:image'),
    url: content('og:url'),
    title: content('og:title'),
  };
};

describe('linkPreviewMetaHTML', () => {
  test('a link to the player shows the picture of the player', () => {
    expect(preview('')).toEqual({
      image: 'https://play.example/link-preview.png',
      twitter: 'https://play.example/link-preview.png',
      url: 'https://play.example/',
      title: 'Be-Music Play',
    });
  });

  test.each([
    [`?release=${ID}&chart=x&from=package:${ID}`, `https://registry.example/cards/releases/${ID}`, `?release=${ID}`],
    [`?release=${ID.toUpperCase()}`, `https://registry.example/cards/releases/${ID}`, `?release=${ID.toUpperCase()}`],
    [`?course=${ID}`, `https://registry.example/cards/courses/${ID}`, `?course=${ID}`],
    ['?replay=score-1', 'https://scoreboard.example/scores/score-1/card', '?replay=score-1'],
  ])('%s shows the picture of what it opens', (search, image, url) => {
    expect(preview(search)).toMatchObject({ image, twitter: image, url: `https://play.example/${url}` });
  });

  test.each([
    '?release=https://elsewhere.example/manifest.json',
    `?release=x&course=${ID}`,
    '?course=../x',
    '?replay=a/b',
    '?replay=%22%3E%3Cscript%3E',
  ])('%s shows the picture of the player', (search) => {
    expect(preview(search)).toMatchObject({
      image: 'https://play.example/link-preview.png',
      url: 'https://play.example/',
    });
  });

  test('a player without a Registry has no Release picture', () => {
    const { REGISTRY_ORIGIN: _, ...env } = ENV;
    expect(preview(`?release=${ID}`, env as typeof ENV).image).toBe('https://play.example/link-preview.png');
  });
});
