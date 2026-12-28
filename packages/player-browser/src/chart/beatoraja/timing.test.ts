import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, it } from 'vite-plus/test';
import {
  computeBeatorajaMeasureBaseBeats,
  hasBeatorajaEventValue,
  isBeatorajaBPMEventChannel,
  isBeatorajaStopEventChannel,
  resolveBeatorajaInitialBPM,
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

    expect(computeBeatorajaMeasureBaseBeats(chart)).toEqual([0, 2, 6, 14]);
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
});
