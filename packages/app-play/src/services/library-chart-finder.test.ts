import type { LibraryChart } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import { findLibraryCharts } from './library-chart-finder.ts';

const chart = (id: string, title: string, totalNotes: number) => ({ id, title, totalNotes }) as LibraryChart;
const wanted = (chartFingerprint: string, title: string | null, noteCount: number) => ({
  chartFingerprint,
  title,
  noteCount,
});

describe('findLibraryCharts', () => {
  const charts = [
    chart('other', 'Other', 10),
    chart('same-title', 'Song', 99),
    chart('song', ' SONG ', 100),
    chart('copy', 'Song', 100),
    chart('renamed', 'My name for it', 200),
    chart('counted', 'Long notes', 300),
  ];
  const fingerprints: Record<string, string> = {
    other: 'f-other',
    'same-title': 'f-99',
    song: 'f-song',
    copy: 'f-song',
    renamed: 'f-renamed',
    counted: 'f-counted',
  };

  test('finds the first chart of each fingerprint, fingerprinting only those that look like one asked for', async () => {
    const fingerprintOf = vi.fn((entry: LibraryChart) => fingerprints[entry.id]);
    const found = await findLibraryCharts(charts, [wanted('f-song', 'song', 100)], { fingerprintOf });
    expect([...found].map(([key, { id }]) => [key, id])).toEqual([['f-song', 'song']]);
    expect(fingerprintOf.mock.calls.map(([{ id }]) => id)).toEqual(['song']);
  });

  test('finds a chart whose title or note count differs, and leaves out one it does not hold', async () => {
    const fingerprintOf = vi.fn((entry: LibraryChart) => fingerprints[entry.id]);
    const found = await findLibraryCharts(
      charts,
      [wanted('f-renamed', 'Its name', 200), wanted('f-counted', 'Long notes', 250), wanted('f-none', null, 5)],
      { fingerprintOf },
    );
    expect(Object.fromEntries([...found].map(([key, { id }]) => [key, id]))).toEqual({
      'f-counted': 'counted',
      'f-renamed': 'renamed',
    });
    expect(fingerprintOf.mock.calls.map(([{ id }]) => id)).not.toContain('other');
  });

  test('lets the screen draw while it works', async () => {
    let now = 0;
    const pause = vi.fn(async () => undefined);
    await findLibraryCharts(charts, [wanted('f-none', 'song', 100)], {
      fingerprintOf: () => ((now += 20), 'x'),
      now: () => now,
      pause,
    });
    expect(pause).toHaveBeenCalled();
  });
});
