import { describe, expect, it } from 'vite-plus/test';
import { beatorajaVolumeIntent, beatorajaVolumesOf } from './volumes.ts';

describe('beatorajaVolumesOf', () => {
  it("shows the whole mix's volume as the system one, in full when the frame does not say", () => {
    expect(beatorajaVolumesOf({ master: 0.8, key: 0.6, bgm: 0.4 })).toEqual({ system: 0.8, key: 0.6, background: 0.4 });
    expect(beatorajaVolumesOf({ key: 0.6, bgm: 0.4 })).toEqual({ system: 1, key: 0.6, background: 0.4 });
    expect(beatorajaVolumesOf(undefined)).toBeUndefined();
  });
});

describe('beatorajaVolumeIntent', () => {
  it('names the volume of the rates 17 to 19 only', () => {
    expect([17, 18, 19].map((id) => beatorajaVolumeIntent(id, 0.5)?.channel)).toEqual(['master', 'key', 'bgm']);
    expect(beatorajaVolumeIntent(17, 0.5)).toEqual({ type: 'set-volume', channel: 'master', value: 0.5 });
    expect(beatorajaVolumeIntent(1, 0.5)).toBeUndefined();
  });
});
