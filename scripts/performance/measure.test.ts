import { describe, expect, it } from 'vite-plus/test';
import { formatCaptures, sampledBytes, summarizeFrames, toCPUProfile, type CaptureSummary } from './measure.ts';

describe('summarizeFrames', () => {
  it('reads the percentiles, the longest frame and the late ones', () => {
    const intervals = [...Array<number>(97).fill(16.7), 20, 40, 100];
    expect(summarizeFrames(intervals)).toEqual({
      frames: 100,
      p50: 16.7,
      p95: 16.7,
      p99: 100,
      max: 100,
      over17: 3,
      over33: 2,
    });
  });

  it('refuses a recording without a frame', () => {
    expect(() => summarizeFrames([])).toThrow('No animation frame');
  });
});

it('adds up the sampled bytes of the whole tree', () => {
  const leaf = { selfSize: 5, children: [] };
  expect(sampledBytes({ selfSize: 1, children: [leaf, { selfSize: 2, children: [leaf] }] })).toBe(13);
});

describe('toCPUProfile', () => {
  const frame = (name: string, line: number) => ({ name, url: 'http://localhost/app.js', line, column: 3 });

  it('turns stacks, running function first, into one call tree', () => {
    const profile = toCPUProfile([
      { timestamp: 2, stackFrames: [frame('draw', 20), frame('tick', 10)] },
      { timestamp: 2.001, stackFrames: [frame('tick', 10)] },
      { timestamp: 2.0025, stackFrames: [] },
      { timestamp: 2.003, stackFrames: [frame('draw', 20), frame('tick', 10)] },
    ]);
    const [root, idle, tick, draw] = profile.nodes;
    expect(profile.nodes).toHaveLength(4);
    expect(root).toMatchObject({ callFrame: { functionName: '(root)' }, children: [idle!.id, tick!.id] });
    expect(tick).toMatchObject({ callFrame: { functionName: 'tick', lineNumber: 9, columnNumber: 2 } });
    expect(tick!.children).toEqual([draw!.id]);
    expect(profile.samples).toEqual([draw!.id, tick!.id, root!.id, draw!.id]);
    expect(profile.timeDeltas).toEqual([0, 1000, 1500, 500]);
    expect([profile.startTime, profile.endTime]).toEqual([2_000_000, 2_003_000]);
  });

  it('counts a gap between samples as idle, not towards the function before it', () => {
    const profile = toCPUProfile([
      { timestamp: 1, stackFrames: [frame('tick', 10)] },
      { timestamp: 1.016, stackFrames: [frame('tick', 10)] },
    ]);
    const [, idle, tick] = profile.nodes;
    expect(idle!.callFrame.functionName).toBe('(idle)');
    expect(profile.samples).toEqual([tick!.id, idle!.id, tick!.id]);
    expect(profile.timeDeltas).toEqual([0, 1000, 15_000]);
    expect(profile.endTime).toBe(1_016_000);
  });

  it('gives an empty profile for no samples', () => {
    expect(toCPUProfile([])).toMatchObject({ samples: [], timeDeltas: [], startTime: 0, endTime: 0 });
  });
});

describe('formatCaptures', () => {
  const row = (name: string, extra: Partial<CaptureSummary> = {}): CaptureSummary => ({
    name,
    elapsedMs: 4000.4,
    frames: 240,
    p50: 16.7,
    p95: 16.7,
    p99: 17,
    max: 20,
    over17: 1,
    over33: 0,
    ...extra,
  });

  it('leaves out the columns no capture has', () => {
    expect(formatCaptures([row('play', { allocatedKBPerFrame: 389.4 }), row('select')])).toBe(
      [
        '| capture | time | p50 | p99 | max | over 33 ms | KB/f |',
        '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
        '| play | 4000 | 16.7 | 17.0 | 20.0 | 0 | 389 |',
        '| select | 4000 | 16.7 | 17.0 | 20.0 | 0 | – |',
      ].join('\n'),
    );
  });

  it('sets a capture beside the one of the same name before it', () => {
    const table = formatCaptures([row('play', { max: 18 }), row('new')], [row('play', { max: 43 })]);
    expect(table).toContain('| play | 4000 → 4000 | 16.7 → 16.7 | 17.0 → 17.0 | 43.0 → 18.0 | 0 → 0 |');
    expect(table).toContain('| new | 4000 | 16.7 |');
  });
});
