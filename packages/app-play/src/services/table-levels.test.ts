import { describe, expect, test, vi } from 'vite-plus/test';
import { LibraryRefresh } from './library-refresh.ts';
import { TableLevels, type TableLevelsDeps } from './table-levels.ts';

const md5 = (n: number) => String(n).padStart(32, '0');
const sha256 = (n: number) => String(n).padStart(64, '0');
const chart = { md5: md5(1), sha256: sha256(1) };

type Table = ReturnType<TableLevelsDeps['tables']>[number];

function harness(tables: Table[], lists: Record<string, unknown>) {
  const refresh = new LibraryRefresh();
  const read = vi.fn(async (url: string): Promise<string> => {
    if (!(url in lists)) throw new Error('offline');
    return JSON.stringify(lists[url]);
  });
  const wanted = vi.fn(() => true);
  const warn = vi.fn();
  const levels = new TableLevels({
    tables: () => tables,
    wanted,
    fetchText: () => read,
    run: (work) => refresh.run(work),
    warn,
  });
  return { levels, read, refresh, wanted, warn };
}

describe('TableLevels', () => {
  test("names a chart's levels in the order of the tables, each table's in the order of its list", async () => {
    const { levels } = harness([{ dataURL: 'a', symbol: '★' }, { dataURL: 'b', symbol: 'sl' }, { dataURL: 'c' }, {}], {
      a: [
        { level: 11, md5: md5(1) },
        { level: 12, md5: md5(2) },
        { level: '?', md5: md5(1) },
        { level: 11, md5: md5(1) },
      ],
      b: [{ level: '7', sha256: sha256(1) }],
      c: [{ level: '', md5: md5(1) }],
    });
    expect(levels.of(chart)).toEqual([]);
    await levels.refresh();
    expect(levels.of(chart)).toEqual(['★11', '★?', 'sl7']);
    expect(levels.of({ md5: md5(3), sha256: sha256(3) })).toEqual([]);
    expect(levels.of(undefined)).toEqual([]);
  });

  test('goes by the SHA-256 before the MD5, and by neither against a different MD5', async () => {
    const { levels } = harness([{ dataURL: 'a' }], {
      a: [
        { level: 'both', md5: md5(1), sha256: sha256(1) },
        { level: 'other SHA-256', md5: md5(1), sha256: sha256(2) },
        { level: 'other MD5', md5: md5(2), sha256: sha256(1) },
      ],
    });
    await levels.refresh();
    expect(levels.of(chart)).toEqual(['both']);
  });

  test('reads a list once, and again when its table is imported again', async () => {
    const tables: Table[] = [{ dataURL: 'a' }];
    const lists: Record<string, unknown> = { a: [{ level: 1, md5: md5(1) }] };
    const { levels, read } = harness(tables, lists);
    await levels.refresh();
    await levels.refresh();
    expect(read).toHaveBeenCalledTimes(1);
    lists.a = [{ level: 2, md5: md5(1) }];
    tables[0] = { dataURL: 'a' };
    await levels.refresh();
    expect(levels.of(chart)).toEqual(['2']);
  });

  test('takes a table imported while it reads, and two tables with one list', async () => {
    const tables: Table[] = [{ dataURL: 'a', symbol: 'x' }];
    const { levels, read } = harness(tables, { a: [{ level: 1, md5: md5(1) }] });
    const first = levels.refresh();
    tables.push({ dataURL: 'a', symbol: 'y' });
    await Promise.all([first, levels.refresh()]);
    expect(read).toHaveBeenCalledTimes(2);
    expect(levels.of(chart)).toEqual(['x1', 'y1']);
  });

  test('reads nothing for a theme that cannot name the tables', async () => {
    const { levels, read, wanted } = harness([{ dataURL: 'a' }], { a: [] });
    wanted.mockReturnValue(false);
    await levels.refresh();
    expect(read).not.toHaveBeenCalled();
  });

  test('goes on past a list that cannot be read, without asking for it at every visit', async () => {
    const { levels, read, warn } = harness([{ dataURL: 'gone' }, { dataURL: 'a' }], { a: [{ level: 1, md5: md5(1) }] });
    await levels.refresh();
    await levels.refresh();
    expect(levels.of(chart)).toEqual(['1']);
    expect(read).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('stops for a play and reads the list again after it', async () => {
    const { levels, read, refresh, warn } = harness([{ dataURL: 'a' }], { a: [{ level: 1, md5: md5(1) }] });
    const reading = levels.refresh();
    refresh.pause();
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    expect(levels.of(chart)).toEqual([]);
    refresh.resume();
    await reading;
    expect(levels.of(chart)).toEqual(['1']);
    expect(warn).not.toHaveBeenCalled();
  });
});
