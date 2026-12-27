import type { BeMusicJSON } from '@be-music/chart-source';

/**
 * What a listed chart keeps of its preservation: the original WAV loader order and branch gates used by LR2 EXTRA,
 * without the formatting data. The lines are the chart's own entries, not copies.
 */
export function listedPreservation(chart: BeMusicJSON): BeMusicJSON['preservation'] {
  const sourceLines = chart.preservation.bms.sourceLines.filter(
    (entry) => entry.kind === 'directive' || (entry.kind === 'header' && /^WAV[0-9A-Z]{2}$/i.test(entry.command)),
  );
  return {
    bms: { sourceLines, objectLines: [] },
    bmson: { lines: [], bpmEvents: [], stopEvents: [], soundChannels: [] },
  };
}

/** Replaces a chart's preservation with a copy of its {@link listedPreservation}, so the source text can be freed. */
export function compactChartPreservation(chart: BeMusicJSON): void {
  const preservation = listedPreservation(chart);
  const { sourceLines } = preservation.bms;
  if (sourceLines.length > 0) preservation.bms.sourceLines = structuredClone(sourceLines);
  chart.preservation = preservation;
}
