import { describe, expect, it } from 'vite-plus/test';
import { OPTIONS_LAYOUT } from './folders.ts';

describe('Options dialog folder layout', () => {
  it('has the tabs in the order a session uses them', () => {
    expect(OPTIONS_LAYOUT.pages.map((page) => page.title)).toEqual([
      'Language',
      'Play',
      'View',
      'Keys',
      'Skin',
      'Audio',
      'Camera',
      'Library',
      'Capture',
      'Scoreboard',
      'Advanced',
    ]);
  });

  it('has unique tab titles', () => {
    const titles = OPTIONS_LAYOUT.pages.map((page) => page.title);
    expect(new Set(titles).size).toBe(titles.length);
  });
});
