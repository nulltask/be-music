import { createBeatResolver, resolveChart } from '@be-music/chart-model';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, it } from 'vite-plus/test';
import {
  collectBeatorajaChartTimedEntries,
  collectBeatorajaChartTimingEntries,
  computeBeatorajaMeasureLayout,
  hasBeatorajaEventValue,
  isBeatorajaBPMEventChannel,
  isBeatorajaStopEventChannel,
  resolveBeatorajaBPMEventValue,
  resolveBeatorajaInitialBPM,
  resolveBeatorajaStopDurationBeats,
} from './timing.ts';

type ChartOverrides = Omit<Partial<BeMusicJSON>, 'metadata' | 'resources'> & {
  metadata?: Partial<BeMusicJSON['metadata']>;
  resources?: Partial<BeMusicJSON['resources']>;
};

function chartWith(overrides: ChartOverrides): BeMusicJSON {
  const empty = createEmptyJSON();
  return {
    ...empty,
    ...overrides,
    metadata: { ...empty.metadata, ...overrides.metadata },
    resources: { ...empty.resources, ...overrides.resources },
  };
}

describe('beatoraja timing helpers', () => {
  it('computes measure base beats with declared lengths and event-referenced trailing measures', () => {
    const chart = chartWith({
      measures: [
        { index: 0, length: 0.5 },
        { index: 2, length: 2 },
      ],
      events: [{ measure: 3, channel: '11', position: [0, 1], value: '01' }],
    });

    expect(computeBeatorajaMeasureLayout(chart)).toEqual({
      measureBaseBeat: [0, 2, 6, 14],
      totalBeats: 18,
    });
  });

  it.each([
    { name: 'half-length', length: 0.5, beats: [1, 5, 7] },
    { name: 'standard', length: 1, beats: [1, 6, 9] },
    { name: '6/4', length: 1.5, beats: [1, 7, 11] },
  ])('places events of a $name measure where the shared resolver does', ({ length, beats }) => {
    const chart = chartWith({
      metadata: { title: '', bpm: 120 },
      resources: { bpm: { AA: 180 }, stop: { BB: 96 } },
      measures: [{ index: 1, length }],
      events: [
        { measure: 0, channel: '08', position: [1, 4], value: 'AA' },
        { measure: 1, channel: '09', position: [1, 2], value: 'BB' },
        { measure: 2, channel: '11', position: [1, 4], value: '01' },
      ],
    });
    const { eventToBeat } = resolveChart(chart).beatResolver;
    const entries = collectBeatorajaChartTimedEntries(chart, eventToBeat, (event) => event.value);

    expect(entries.map((entry) => entry.beat)).toEqual(beats);
    expect(entries.map((entry) => entry.beat)).toEqual(chart.events.map(eventToBeat));
    expect(collectBeatorajaChartTimingEntries(chart).map((entry) => entry.beat)).toEqual(beats.slice(0, 2));
  });

  it('filters empty event values consistently', () => {
    expect(hasBeatorajaEventValue('')).toBe(false);
    expect(hasBeatorajaEventValue('00')).toBe(false);
    expect(hasBeatorajaEventValue('01')).toBe(true);
  });

  it('resolves the initial BPM with beatoraja fallback semantics', () => {
    expect(resolveBeatorajaInitialBPM(chartWith({ metadata: { title: '', bpm: 175 } }))).toBe(175);
    expect(resolveBeatorajaInitialBPM(chartWith({ metadata: { title: '', bpm: 0 } }))).toBe(130);
  });

  it('classifies BPM and STOP timing channels', () => {
    expect(isBeatorajaBPMEventChannel('03')).toBe(true);
    expect(isBeatorajaBPMEventChannel('08')).toBe(true);
    expect(isBeatorajaBPMEventChannel('09')).toBe(false);
    expect(isBeatorajaStopEventChannel('09')).toBe(true);
    expect(isBeatorajaStopEventChannel('08')).toBe(false);
  });

  it('resolves BPM event values from inline hex and case-insensitive table keys', () => {
    expect(resolveBeatorajaBPMEventValue('03', 'F0')).toBe(240);
    expect(resolveBeatorajaBPMEventValue('08', 'aa', { AA: '175.5' })).toBe(175.5);
    expect(resolveBeatorajaBPMEventValue('08', 'BB', { bb: 90 })).toBe(90);
    expect(resolveBeatorajaBPMEventValue('09', 'AA', { AA: 120 })).toBeUndefined();
  });

  it('resolves STOP table values into beat durations', () => {
    expect(resolveBeatorajaStopDurationBeats('XX', { xx: 192 })).toBe(4);
    expect(resolveBeatorajaStopDurationBeats('YY', { YY: '96' })).toBe(2);
    expect(resolveBeatorajaStopDurationBeats('ZZ', { ZZ: 0 })).toBeUndefined();
  });

  it('collects resolved BPM and STOP timing entries in beat order', () => {
    const chart = chartWith({
      metadata: { title: '', bpm: 130 },
      resources: {
        bpm: { AA: 180 },
        stop: { BB: 96 },
      },
      events: [
        { measure: 0, channel: '11', position: [1, 2], value: '01' },
        { measure: 0, channel: '09', position: [1, 2], value: 'BB' },
        { measure: 0, channel: '08', position: [1, 2], value: 'AA' },
        { measure: 1, channel: '03', position: [0, 1], value: '78' },
        { measure: 1, channel: '08', position: [1, 2], value: 'ZZ' },
        { measure: 1, channel: '09', position: [1, 2], value: 'ZZ' },
      ],
    });

    expect(collectBeatorajaChartTimingEntries(chart)).toEqual([
      { beat: 2, kind: 'bpm', bpm: 180 },
      { beat: 2, kind: 'stop', durationBeats: 2 },
      { beat: 4, kind: 'bpm', bpm: 120 },
    ]);
  });

  it('collects note entries after same-beat timing entries', () => {
    const chart = chartWith({
      metadata: { title: '', bpm: 130 },
      resources: {
        bpm: { AA: 180 },
        stop: { BB: 96 },
      },
      events: [
        { measure: 0, channel: '11', position: [1, 2], value: '01' },
        { measure: 0, channel: '09', position: [1, 2], value: 'BB' },
        { measure: 0, channel: '08', position: [1, 2], value: 'AA' },
      ],
    });

    expect(
      collectBeatorajaChartTimedEntries(chart, createBeatResolver(chart).eventToBeat, (event) =>
        event.channel === '11' ? { channel: event.channel, value: event.value } : undefined,
      ),
    ).toEqual([
      { beat: 2, kind: 'bpm', bpm: 180 },
      { beat: 2, kind: 'stop', durationBeats: 2 },
      { beat: 2, kind: 'note', note: { channel: '11', value: '01' } },
    ]);
  });
});
