import { BUTTON_NOTE_LOOKS, type BeMusicLaneFrame } from '@be-music/player-skin-sdk';
import { Container, type Sprite } from 'pixi.js';
import { describe, expect, it } from 'vite-plus/test';
import { ChildPool } from '../pixi-kit/index.ts';
import { drawHoldEmbers } from './hold-embers.ts';
import { LANE_LIGHTS } from './style.ts';

const HELD: BeMusicLaneFrame = {
  channel: '11',
  kind: 'white',
  x: 100,
  w: 40,
  top: 0,
  bottom: 400,
  beam: 1,
  holding: true,
  holdStartedAtMs: 1000,
  holdTop: 340,
};

function draw(lanes: readonly BeMusicLaneFrame[], amount: number, nowMs = 2000): Sprite[] {
  const layer = new Container();
  const pool = new ChildPool(layer);
  pool.begin();
  drawHoldEmbers(pool, lanes, nowMs, amount);
  pool.end();
  // The pool parents its sprites to a host container of its own.
  return layer.children.flatMap((host) => host.children).filter((child) => child.visible) as Sprite[];
}

describe('drawHoldEmbers', () => {
  it('draws nothing on a lane that is not held', () => {
    expect(draw([{ ...HELD, holding: false }], 1)).toHaveLength(0);
    expect(draw([{ ...HELD, holdStartedAtMs: undefined }], 1)).toHaveLength(0);
  });

  it('lights the judgement line in the colour of the lane', () => {
    const [halo] = draw([HELD], 0);
    expect(halo!.x).toBe(120);
    expect(halo!.y).toBe(398);
    expect(halo!.tint).toBe(LANE_LIGHTS.white.glow);
  });

  it("lights it in the button's colour in 9 KEY", () => {
    expect(draw([{ ...HELD, button: 'green' }], 0)[0]!.tint).toBe(BUTTON_NOTE_LOOKS.green.face);
  });

  it('keeps the embers inside the note and under its end', () => {
    const [, ...embers] = draw([HELD], 1);
    expect(embers.length).toBeGreaterThan(2);
    for (const { x, y } of embers) {
      expect(x).toBeGreaterThan(100);
      expect(x).toBeLessThan(140);
      expect(y).toBeGreaterThan(340);
      expect(y).toBeLessThanOrEqual(400);
    }
  });

  it('thins the embers with the effects and leaves only the light on the line without them', () => {
    expect(draw([HELD], 0.4).length).toBeLessThan(draw([HELD], 1).length);
    expect(draw([HELD], 0)).toHaveLength(1);
  });
});
