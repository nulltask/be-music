import { describe, expect, test } from 'vite-plus/test';
import { searchPhrase, searchTerms, searchTextCondition, trackSearchCondition } from './search-text.ts';

describe('searchPhrase', () => {
  test('quotes the text as one phrase of the search_text column, doubling its double quotes', () => {
    expect(searchPhrase('light over')).toBe('search_text : "light over"');
    expect(searchPhrase('say "hi"')).toBe('search_text : "say ""hi"""');
  });
});

describe('searchTerms', () => {
  test('splits a search at its spaces, each word once', () => {
    expect(searchTerms('roop colorbar')).toEqual(['roop', 'colorbar']);
    expect(searchTerms(' roop  roop ')).toEqual(['roop']);
    expect(searchTerms('')).toEqual([]);
  });
});

describe('searchTextCondition', () => {
  test('asks for every word, the longer ones through the index and the shorter ones with LIKE', () => {
    expect(searchTextCondition('t', 'difficulty_tables_search', 'dj roop colorbar')).toEqual({
      sql: `t.id in (select id from difficulty_tables_search where difficulty_tables_search match ?) and t.search_text like ? escape '\\'`,
      params: ['search_text : "roop" AND search_text : "colorbar"', '%dj%'],
    });
  });

  test('searches three or more characters through the FTS5 index', () => {
    expect(searchTextCondition('t', 'difficulty_tables_search', 'abc')).toEqual({
      sql: 't.id in (select id from difficulty_tables_search where difficulty_tables_search match ?)',
      params: ['search_text : "abc"'],
    });
    expect(searchTextCondition('c', 'courses_search', '白い夜').params).toEqual(['search_text : "白い夜"']);
  });

  test('reads the stored text with LIKE for a shorter search, which no trigram covers', () => {
    expect(searchTextCondition('c', 'packages_search', '白い')).toEqual({
      sql: `c.search_text like ? escape '\\'`,
      params: ['%白い%'],
    });
    expect(searchTextCondition('t', 'difficulty_tables_search', '5%').params).toEqual(['%5\\%%']);
  });

  test('counts characters as code points, as the tokenizer does', () => {
    expect(searchTextCondition('t', 'difficulty_tables_search', '🎵🎵').sql).toContain('like');
    expect(searchTextCondition('t', 'difficulty_tables_search', '🎵🎵🎵').sql).toContain('match');
  });
});

describe('trackSearchCondition', () => {
  test('looks for each word in the search text and in the name of the Publisher, as typed and as normalized', () => {
    expect(trackSearchCondition(' ＲＯＯＰ  colorbar　colorbar')?.params).toEqual([
      'search_text : "roop"',
      '["ＲＯＯＰ","roop"]',
      'search_text : "colorbar"',
      '["colorbar"]',
    ]);
  });

  test('reads the stored text with LIKE for a shorter word', () => {
    const condition = trackSearchCondition('5%');
    expect(condition?.sql).toContain('t.search_text like ?');
    expect(condition?.params).toEqual(['%5\\%%', '["5%"]']);
  });

  test('is none for an empty search', () => {
    expect(trackSearchCondition(' 　')).toBeUndefined();
  });

  test('keeps the longest search within the 100 parameters D1 takes', () => {
    const words = Array.from({ length: 32 }, (_, index) => String.fromCodePoint(0x3042 + index));
    expect(trackSearchCondition(words.join(' '))?.params).toHaveLength(64);
  });
});
