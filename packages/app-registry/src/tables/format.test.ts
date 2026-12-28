import { describe, expect, test } from 'vite-plus/test';
import {
  entriesNotListed,
  orderedLevels,
  parseTableTSV,
  servedEntries,
  tableHeader,
  tableTSV,
  type TableEntry,
} from './format.ts';

describe('Difficulty table format', () => {
  test('reads and writes the tab-separated entries', () => {
    const entries: TableEntry[] = [
      { md5: 'a'.repeat(32), level: '1', title: 'One\ttwo', url: 'https://example.com/' },
      { md5: 'b'.repeat(32), level: '2', comment: 'c', releaseId: '0190a0a0-0000-7000-8000-000000000000' },
    ];
    expect(tableTSV(entries).split('\n')[0]).toBe(`1\t${'a'.repeat(32)}\t\tOne two\t\thttps://example.com/`);
    expect(parseTableTSV(`${tableTSV(entries)}\n\n`)).toEqual([
      { level: '1', md5: 'a'.repeat(32), title: 'One two', url: 'https://example.com/' },
      { level: '2', md5: 'b'.repeat(32), comment: 'c', releaseId: '0190a0a0-0000-7000-8000-000000000000' },
    ]);
  });

  test('serves the entries of listed Releases and external charts, without the link', () => {
    const stored = [
      { md5: 'a'.repeat(32), level: '1', releaseId: 'kept' },
      { md5: 'b'.repeat(32), level: '1', releaseId: 'gone' },
      { md5: 'c'.repeat(32), level: '2' },
    ];
    expect(servedEntries(stored, new Set(['kept']))).toEqual([
      { md5: 'a'.repeat(32), level: '1' },
      { md5: 'c'.repeat(32), level: '2' },
    ]);
  });

  test('leaves out the entries of charts the table lists already', () => {
    const listed = [{ md5: 'a' }, { md5: 'b' }];
    const added = [
      { md5: 'c', level: '1' },
      { md5: 'a', level: '2' },
      { md5: 'c', level: '3' },
    ];
    expect(entriesNotListed(listed, added)).toEqual([
      { md5: 'c', level: '1' },
      { md5: 'c', level: '3' },
    ]);
  });

  test('orders levels and writes the header', () => {
    expect(orderedLevels(['3'], [{ level: '1' }, { level: '3' }, { level: '2' }, { level: '1' }])).toEqual([
      '3',
      '1',
      '2',
    ]);
    expect(tableHeader({ name: 'T', symbol: '★', levelOrder: [] }, [])).toEqual({
      name: 'T',
      symbol: '★',
      data_url: 'data.json',
    });
  });
});
