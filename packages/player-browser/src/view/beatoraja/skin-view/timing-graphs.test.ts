import { Container, Graphics } from 'pixi.js';
import { describe, expect, it } from 'vite-plus/test';
import { countTimingDistribution } from './timing-layout.ts';
import { fixtureContext, fixtureDestination, fixtureView } from './view-fixture.ts';

const RECT = { x: 10, y: 20, w: 300, h: 40 };
const window = (ms: number) => ({ earlyMs: ms, lateMs: ms });
const WINDOWS = { perfect: window(20), great: window(60), good: window(150), bad: window(220) };

describe('timingvisualizer[] and hiterrorvisualizer[]', () => {
  const skin = {
    timingvisualizer: [{ id: 'timing' }],
    hiterrorvisualizer: [{ id: 'meter' }],
    destination: [fixtureDestination('timing', RECT), fixtureDestination('meter', RECT)],
  };

  it('stay hidden on a screen without judgments', () => {
    const view = fixtureView(skin);
    view.update(fixtureContext());
    expect(view.renderableChildren.map(({ visible }) => visible)).toEqual([false, false]);
    view.dispose();
  });

  it('show from the start of a play and paint again for another judgment only', () => {
    let samples: readonly { deltaMs: number }[] = [];
    const view = fixtureView(skin, {
      resolveTimingSamples: () => samples,
      resolveTimingJudgeWindows: () => WINDOWS,
    });
    view.update(fixtureContext());
    const [timing, meter] = view.renderableChildren as [Container, Graphics];
    expect([timing.visible, meter.visible]).toEqual([true, true]);
    const lines = timing.children[1] as Graphics;
    expect(lines.context.instructions).toHaveLength(0);
    samples = [{ deltaMs: -20 }];
    view.update(fixtureContext(16));
    expect(lines.context.instructions).toHaveLength(1);
    const painted = [...meter.context.instructions];
    view.update(fixtureContext(32));
    expect(meter.context.instructions.every((instruction, index) => instruction === painted[index])).toBe(true);
    view.dispose();
  });
});

describe('timingdistributiongraph[]', () => {
  const skin = {
    timingdistributiongraph: [{ id: 'graph', width: 301, lineWidth: 1 }],
    destination: [fixtureDestination('graph', RECT)],
  };

  it('stretches the finished play over its destination, and hides without one', () => {
    let play: { distribution: ReturnType<typeof countTimingDistribution>; windows: typeof WINDOWS } | undefined;
    const view = fixtureView(skin, { resolveTimingDistribution: () => play });
    view.update(fixtureContext());
    const graph = view.renderableChildren[0] as Graphics;
    expect(graph.visible).toBe(false);
    play = { distribution: countTimingDistribution([0, 0, 5]), windows: WINDOWS };
    view.update(fixtureContext());
    expect(graph.visible).toBe(true);
    expect(graph.scale.x).toBeCloseTo(300 / 301);
    expect(graph.scale.y).toBeCloseTo(4);
    view.dispose();
  });
});
