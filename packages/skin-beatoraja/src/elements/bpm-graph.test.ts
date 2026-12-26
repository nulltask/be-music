import { describe, expect, it } from 'vite-plus/test';
import { normalizeBeatorajaBPMGraphs } from './bpm-graph.ts';

describe('normalizeBeatorajaBPMGraphs', () => {
  const ids = (input: unknown): unknown[] => normalizeBeatorajaBPMGraphs(input).map((graph) => graph.id);

  it("keeps numeric and string ids, with beatoraja's defaults", () => {
    expect(normalizeBeatorajaBPMGraphs([{ id: 42 }])).toEqual([
      {
        id: 42,
        delay: 0,
        lineWidth: 2,
        mainBPMColor: 0x00ff00,
        minBPMColor: 0x0000ff,
        maxBPMColor: 0xff0000,
        otherBPMColor: 0xffff00,
        stopLineColor: 0xff00ff,
        transitionLineColor: 0x7f7f7f,
        ifCodes: [],
      },
    ]);
    expect(ids([{ id: 'bpmgraph' }])).toEqual(['bpmgraph']);
  });

  it('reads the delay, the line width and the colours', () => {
    const [graph] = normalizeBeatorajaBPMGraphs([
      { id: 'bpm', delay: 1500, lineWidth: 3, mainBPMColor: 'ffffff', stopLineColor: '#112233ff' },
    ]);
    expect(graph).toMatchObject({ delay: 1500, lineWidth: 3, mainBPMColor: 0xffffff, stopLineColor: 0x112233 });
    // `SkinBPMGraph` takes a delay and a width above 0 only.
    expect(normalizeBeatorajaBPMGraphs([{ id: 'bpm', delay: -1, lineWidth: 0 }])[0]).toMatchObject({
      delay: 0,
      lineWidth: 2,
    });
  });

  it('drops entries without an id', () => {
    expect(ids([{ src: 0 }, { id: 'ok' }])).toEqual(['ok']);
  });

  it('preserves ifCodes from `if`-gated entries', () => {
    expect(normalizeBeatorajaBPMGraphs([{ if: [920], values: [{ id: 'bpm' }] }])[0]?.ifCodes).toEqual([920]);
  });

  it('returns an empty array when input is missing or malformed', () => {
    expect(normalizeBeatorajaBPMGraphs(undefined)).toEqual([]);
    expect(normalizeBeatorajaBPMGraphs(null)).toEqual([]);
    expect(normalizeBeatorajaBPMGraphs('not-an-array')).toEqual([]);
  });
});
