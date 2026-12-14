import { describe, expect, it } from 'vite-plus/test';
import {
  scoreboardChartsetURL,
  scoreboardChartURL,
  scoreboardCourseURL,
  scoreboardCreatorURL,
  scoreboardOrigin,
} from './scoreboard-origin.ts';

describe('scoreboardOrigin', () => {
  it('takes the configured origin', () => {
    expect(
      scoreboardOrigin(
        { SCOREBOARD_ORIGIN: 'https://scoreboard.example.workers.dev' },
        'https://registry.example.workers.dev/x',
      ),
    ).toBe('https://scoreboard.example.workers.dev/');
  });

  it('follows the request host when none is configured or it is malformed', () => {
    expect(scoreboardOrigin({}, 'https://registry.be-music.app/tracks')).toBe('https://scoreboard.be-music.app/');
    expect(scoreboardOrigin({ SCOREBOARD_ORIGIN: 'ftp://x' }, 'https://registry.preview.be-music.app/')).toBe(
      'https://scoreboard.preview.be-music.app/',
    );
  });
});

describe('Scoreboard links', () => {
  const origin = 'https://scoreboard.be-music.app/';

  it('links a chart, a course and a creator', () => {
    expect(scoreboardChartURL(origin, 'bmfp0:ab')).toBe('https://scoreboard.be-music.app/charts/bmfp0%3Aab');
    expect(scoreboardCourseURL(origin, 'bmcourse0:cd')).toBe('https://scoreboard.be-music.app/courses/bmcourse0%3Acd');
    expect(scoreboardCreatorURL(origin, 'track', 'id')).toBe('https://scoreboard.be-music.app/creators/track/id');
    expect(scoreboardChartsetURL(origin, '42')).toBe('https://scoreboard.be-music.app/chartsets/42');
  });
});
