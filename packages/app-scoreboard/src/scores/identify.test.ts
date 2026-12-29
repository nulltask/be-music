import { describe, expect, test } from 'vite-plus/test';
import { makeChart, makeReplay } from '../test-support/support.ts';
import { identifyPlay } from './submit.ts';

const chart = makeChart(['#00111:01010101']);

describe('identifyPlay', () => {
  test('ignores when and by what software a play was recorded', () => {
    const play = makeReplay(chart, { noteCount: 4, hits: 3 });
    const redated = { ...play, createdAt: '2030-01-01T00:00:00.000Z', recorder: { name: 'x' } };
    expect(identifyPlay(redated, chart.playFingerprint)).toBe(identifyPlay(play, chart.playFingerprint));
  });

  test('is the same after an edit of what the play looked like', () => {
    const play = makeReplay(chart, { noteCount: 4, hits: 3 });
    const edited = { ...play, play: { ...play.play, view: { hiSpeed: 9 }, options: { displayAreaInfo: 'ON' } } };
    expect(identifyPlay(edited, chart.playFingerprint)).toBe(identifyPlay(play, chart.playFingerprint));
  });

  test('tells plays without a press apart by when they were recorded', () => {
    const play = { ...makeReplay(chart, { noteCount: 4, hits: 0 }), createdAt: '2030-01-01T00:00:00.000Z' };
    expect(play.inputs).toEqual([]);
    const id = identifyPlay(play, chart.playFingerprint);
    expect(identifyPlay(structuredClone(play), chart.playFingerprint)).toBe(id);
    expect(identifyPlay({ ...play, createdAt: '2030-01-01T00:00:00.001Z' }, chart.playFingerprint)).not.toBe(id);
  });

  test('changes with the inputs, the scoring settings, or the chart that was played', () => {
    const play = makeReplay(chart, { noteCount: 4, hits: 3 });
    const id = identifyPlay(play, chart.playFingerprint);
    expect(identifyPlay(makeReplay(chart, { noteCount: 4, hits: 2 }), chart.playFingerprint)).not.toBe(id);
    expect(identifyPlay({ ...play, play: { ...play.play, gauge: { p1: 'HARD' } } }, chart.playFingerprint)).not.toBe(
      id,
    );
    const quit = { ...play.play, end: { reason: 'quit', timeUs: 1 } } as const;
    expect(identifyPlay({ ...play, play: quit }, chart.playFingerprint)).not.toBe(id);
    expect(identifyPlay(play, 'bmfp0:other')).not.toBe(id);
  });
});
