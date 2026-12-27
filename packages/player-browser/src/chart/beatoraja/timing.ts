import { createBeatResolver } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';

export function hasBeatorajaEventValue(value: string): boolean {
  return value !== '00' && value !== '';
}

export function resolveBeatorajaInitialBPM(chart: BeMusicJSON): number {
  return chart.metadata.bpm > 0 ? chart.metadata.bpm : 130;
}

export function isBeatorajaBPMEventChannel(channel: string): boolean {
  return channel === '03' || channel === '08';
}

export function isBeatorajaStopEventChannel(channel: string): boolean {
  return channel === '09';
}

/** The beat each measure of the chart starts at, by measure index. */
export function computeBeatorajaMeasureBaseBeats(chart: BeMusicJSON): number[] {
  let maxMeasure = 0;
  for (const event of chart.events ?? []) {
    if (event.measure > maxMeasure) maxMeasure = event.measure;
  }
  for (const measure of chart.measures ?? []) {
    const idx = Math.max(0, Math.floor(measure.index));
    if (idx > maxMeasure) maxMeasure = idx;
  }
  const { measureToBeat } = createBeatResolver(chart);
  const measureBaseBeat: number[] = [];
  for (let m = 0; m <= maxMeasure; m += 1) {
    measureBaseBeat.push(measureToBeat(m));
  }
  return measureBaseBeat;
}
