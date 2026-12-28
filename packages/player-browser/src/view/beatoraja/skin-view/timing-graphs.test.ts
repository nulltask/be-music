import { createPlayState, reducePlayState } from '@be-music/player-scene-model';
import { Container, Graphics } from 'pixi.js';
import { describe, expect, it } from 'vite-plus/test';
import { BeatorajaPlayBridge } from '../play-bridge.ts';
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

describe('hiterrorvisualizer[] in a play', () => {
  /** How many ms from the middle the average's marker stands after a press 40 ms late and `misses` missed notes. */
  function averageAfter(misses: number): number {
    let state = createPlayState({ totalSeconds: 100, view: { covers: [] } });
    const bridge = new BeatorajaPlayBridge({ chartPlayVariant: '7', baseOps: new Set() });
    const view = fixtureView(
      {
        hiterrorvisualizer: [{ id: 'meter', emaMode: 2 }],
        destination: [fixtureDestination('meter', { x: 0, y: 0, w: 301, h: 60 })],
      },
      { resolveTimingSamples: () => bridge.resolveTimingSamples(), resolveTimingJudgeWindows: () => WINDOWS },
    );
    const draw = (nowMs: number) => {
      bridge.update({ nowMs, state, events: [] });
      view.update(fixtureContext(nowMs));
    };
    draw(0);
    const presses = [{ judge: 'GREAT', deltaMs: 40 }, ...Array(misses).fill({ judge: 'POOR', deltaMs: 220 })];
    for (const [index, press] of presses.entries()) {
      const atMs = (index + 1) * 100;
      const judge = { ...press, combo: 0, channel: '11' };
      state = reducePlayState(state, { type: 'judge', judge, seconds: atMs / 1000, atMs });
      draw(atMs);
    }
    // The marker is the meter's only polygon, and its first corner stands on the average.
    const shapes = (view.renderableChildren[0] as Graphics).context.instructions.flatMap(
      ({ data }) => (data as { path: { instructions: { action: string; data: unknown[] }[] } }).path.instructions,
    );
    const [corners] = shapes.find(({ action }) => action === 'poly')!.data as [number[]];
    view.dispose();
    return corners[0]! - 150;
  }

  it('moves its average for a press and leaves it as it was for a missed note', () => {
    expect([0, 1, 10].map(averageAfter)).toEqual([4, 4, 4]);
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
