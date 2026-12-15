import { describe, expect, test } from 'vite-plus/test';
import { searchPhrase, searchTextCondition } from './search-text.ts';

describe('searchPhrase', () => {
  test('quotes the text as one phrase of the search_text column, doubling its double quotes', () => {
    expect(searchPhrase('light over')).toBe('search_text : "light over"');
    expect(searchPhrase('say "hi"')).toBe('search_text : "say ""hi"""');
  });
});

describe('searchTextCondition', () => {
  test('searches three or more characters through the FTS5 index', () => {
    expect(searchTextCondition('t', 'tracks_search', 'abc')).toEqual({
      sql: 't.id in (select id from tracks_search where tracks_search match ?)',
      param: 'search_text : "abc"',
    });
    expect(searchTextCondition('c', 'courses_search', '白い夜').param).toBe('search_text : "白い夜"');
  });

  test('reads the stored text with LIKE for a shorter search, which no trigram covers', () => {
    expect(searchTextCondition('c', 'packages_search', '白い')).toEqual({
      sql: `c.search_text like ? escape '\\'`,
      param: '%白い%',
    });
    expect(searchTextCondition('t', 'tracks_search', '5%').param).toBe('%5\\%%');
  });

  test('counts characters as code points, as the tokenizer does', () => {
    expect(searchTextCondition('t', 'tracks_search', '🎵🎵').sql).toContain('like');
    expect(searchTextCondition('t', 'tracks_search', '🎵🎵🎵').sql).toContain('match');
  });
});
