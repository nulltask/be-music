import { describe, expect, it } from 'vite-plus/test';
import { Container } from 'pixi.js';
import { Entrances } from './motion.ts';

function resting(): Container {
  const node = new Container();
  node.position.set(100, 50);
  node.alpha = 0.8;
  return node;
}

describe('Entrances', () => {
  it('brings a node in to where it was placed', () => {
    const node = resting();
    const entrances = new Entrances();
    entrances.add(node, 1000, 200, -40, 10);
    entrances.step(1000);
    expect([node.x, node.y, node.alpha]).toEqual([60, 60, 0]);
    entrances.step(1100);
    expect(node.x).toBeGreaterThan(60);
    expect(node.x).toBeLessThan(100);
    entrances.step(1200);
    expect([node.x, node.y, node.alpha]).toEqual([100, 50, 0.8]);
  });

  it('holds a node back until its turn', () => {
    const node = resting();
    const entrances = new Entrances();
    entrances.add(node, 2000, 200, -40);
    entrances.step(1000);
    expect([node.x, node.alpha]).toEqual([60, 0]);
  });

  it('leaves arrived, destroyed and forgotten nodes alone', () => {
    const [arrived, gone, forgotten] = [resting(), resting(), resting()];
    const entrances = new Entrances();
    entrances.add(arrived, 0, 100, -40);
    entrances.add(gone, 0, 100, -40);
    gone.destroy();
    entrances.step(100);
    arrived.x = 7;
    entrances.step(150);
    expect(arrived.x).toBe(7);
    entrances.add(forgotten, 0, 100, -40);
    entrances.reset();
    entrances.step(10);
    expect(forgotten.x).toBe(100);
  });
});
