import { describe, expect, test } from 'vite-plus/test';
import {
  contextReturnPath,
  cookieValue,
  publisherContextCookie,
  resolvePublisherContext,
  PUBLISHER_CONTEXT_COOKIE,
} from './context.ts';
import type { MyPublishers } from './teams.ts';

const artist = { id: 'a', kind: 'artist', slug: 'amy', displayName: 'Amy' } as const;
const team = { id: 't', kind: 'team', slug: 'crew', displayName: 'Crew', role: 'editor' } as const;
const mine: MyPublishers = { artist, teams: [team] };

describe('resolvePublisherContext', () => {
  test('acts as the remembered Publisher while the Account can, else as its Artist', () => {
    expect(resolvePublisherContext(mine, 't')).toEqual({ current: team, options: [artist, team] });
    expect(resolvePublisherContext(mine, undefined)?.current).toBe(artist);
    expect(resolvePublisherContext(mine, 'left-team')?.current).toBe(artist);
  });

  test('falls back to a Team without an Artist, and to nothing without a Publisher', () => {
    expect(resolvePublisherContext({ artist: null, teams: [team] }, undefined)?.current).toBe(team);
    expect(resolvePublisherContext({ artist: null, teams: [] }, 't')).toBeUndefined();
  });
});

describe('the context cookie', () => {
  test('is read from a Cookie header by its exact name', () => {
    const header = `x-${PUBLISHER_CONTEXT_COOKIE}=no; ${PUBLISHER_CONTEXT_COOKIE}=abc; other=1`;
    expect(cookieValue(header, PUBLISHER_CONTEXT_COOKIE)).toBe('abc');
    expect(cookieValue('other=1', PUBLISHER_CONTEXT_COOKIE)).toBeUndefined();
    expect(cookieValue(undefined, PUBLISHER_CONTEXT_COOKIE)).toBeUndefined();
  });

  test('is HTTP-only, lax and secure on HTTPS', () => {
    expect(publisherContextCookie('abc', true)).toBe(
      'registry-publisher=abc; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax; Secure',
    );
    expect(publisherContextCookie('abc', false)).not.toContain('Secure');
  });
});

describe('contextReturnPath', () => {
  test('returns to a path of this site only', () => {
    expect(contextReturnPath('/packages?q=a#yours')).toBe('/packages?q=a#yours');
    for (const other of [undefined, '', 'https://evil.example/', '//evil.example', '/\\evil.example', 'drafts']) {
      expect(contextReturnPath(other)).toBe('/');
    }
  });

  test('reads the path as the browser that follows it does', () => {
    // The parser drops tabs and line breaks, takes a backslash for a slash and resolves dot segments.
    for (const other of ['/\t/other.example', '/\n/other.example', '/\t\\other.example', '/.//other.example', '//']) {
      expect(contextReturnPath(other)).toBe('/');
    }
  });
});
