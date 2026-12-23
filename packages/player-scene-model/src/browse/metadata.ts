import type { LibraryChart } from '../library/entries.ts';

export function browseLevel({ playLevel }: LibraryChart): number | undefined {
  if (typeof playLevel !== 'string') return playLevel;
  return playLevel.trim() ? Number(playLevel) : undefined;
}

export function browseBPM(chart: LibraryChart): number | undefined {
  return chart.catalogStats?.bpm?.initial ?? chart.bpm;
}

export function browseNotes(chart: LibraryChart): number | undefined {
  // Remote rows use zero until the catalog reports a count.
  return chart.catalogStats?.noteCount ?? (chart.totalNotes > 0 || !chart.availability ? chart.totalNotes : undefined);
}
