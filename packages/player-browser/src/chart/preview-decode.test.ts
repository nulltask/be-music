import { describe, expect, it } from 'vite-plus/test';
import { orderPreviewDecodePaths } from './preview-decode.ts';

describe('orderPreviewDecodePaths', () => {
  const wav = { '01': 'bgm.ogg', '02': 'kick.wav', '03': 'snare.wav', '04': 'hat.wav' };

  it('orders the paths by their nearest trigger to the bars picked, each once', () => {
    const triggers = [
      { seconds: 0, sampleKey: '01' },
      { seconds: 10, sampleKey: '02' },
      { seconds: 30, sampleKey: '02' },
      { seconds: 21, sampleKey: '03' },
      { seconds: 50, sampleKey: '04' },
    ];
    expect(orderPreviewDecodePaths(triggers, wav, 20)).toEqual(['snare.wav', 'kick.wav', 'bgm.ogg', 'hat.wav']);
  });

  it('takes the earlier trigger first on a tie, and the chart start without bars picked', () => {
    const triggers = [
      { seconds: 12, sampleKey: '03' },
      { seconds: 8, sampleKey: '02' },
      { seconds: 0, sampleKey: '01' },
    ];
    expect(orderPreviewDecodePaths(triggers, wav, 10)).toEqual(['kick.wav', 'snare.wav', 'bgm.ogg']);
    expect(orderPreviewDecodePaths(triggers, wav, Number.NaN)).toEqual(['bgm.ogg', 'kick.wav', 'snare.wav']);
  });

  it('shares one path between slots and leaves out a slot without one', () => {
    const triggers = [
      { seconds: 1, sampleKey: 'AA' },
      { seconds: 2, sampleKey: 'BB' },
      { seconds: 3, sampleKey: 'ZZ' },
    ];
    expect(orderPreviewDecodePaths(triggers, { AA: 'same.wav', BB: 'same.wav' }, 0)).toEqual(['same.wav']);
  });
});
