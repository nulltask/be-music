import { resolveBeatorajaGaugeParts } from '@be-music/skin-beatoraja';
import { describe, expect, it } from 'vite-plus/test';
import { changedModeGauges } from './changed-mode-gauges.ts';

describe('changedModeGauges', () => {
  const parts = (...args: Parameters<typeof changedModeGauges>): number | undefined => {
    const gauges = changedModeGauges(...args);
    return gauges === undefined ? undefined : resolveBeatorajaGaugeParts(50, gauges);
  };

  it('has none for a play in the mode of its chart', () => {
    expect(parts({}, 'beatoraja', '7')).toBeUndefined();
    expect(parts({ sevenToNineApplied: false, battleMode: 'OFF' }, 'beatoraja', '7')).toBeUndefined();
  });

  it("takes the 9-key gauges after 7 TO 9, and the chart's own on both sides in a BATTLE", () => {
    expect(parts({ sevenToNineApplied: true }, 'beatoraja', '7')).toBe(96);
    expect(parts({ battleMode: 'BATTLE' }, 'beatoraja', '7')).toBe(50);
    expect(parts({ battleMode: 'BATTLE' }, 'beatoraja', '10')).toBe(64);
  });

  it('takes the gauges of the source the play runs on', () => {
    expect(parts({ sevenToNineApplied: true }, 'lr2', '7')).toBe(50);
  });
});
