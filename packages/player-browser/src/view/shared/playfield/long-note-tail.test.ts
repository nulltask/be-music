import { describe, expect, it } from 'vite-plus/test';
import { resolveLongNoteTail } from './long-note-tail.ts';

describe('resolveLongNoteTail', () => {
  it.each(['lr2', 'beatoraja', '____', 'plugout'])(
    'lets go of a charge note on a key or a wheel under %s',
    (ruleset) => {
      for (const kind of ['white', 'black', 'wheel-up', 'wheel-down'] as const) {
        expect(resolveLongNoteTail(kind, 'cn', ruleset)).toEqual({ releaseTail: true });
        expect(resolveLongNoteTail(kind, 'hcn', ruleset)).toEqual({ releaseTail: true });
      }
    },
  );

  it.each(['lr2', 'beatoraja', '____'])('spins a scratch charge note back under %s', (ruleset) => {
    expect(resolveLongNoteTail('scratch', 'cn', ruleset)).toEqual({ backSpinScratch: true });
    expect(resolveLongNoteTail('scratch', 'hcn', ruleset)).toEqual({ backSpinScratch: true });
  });

  it('asks for neither on a plugout scratch, which is held to its end', () => {
    expect(resolveLongNoteTail('scratch', 'cn', 'plugout')).toEqual({});
    expect(resolveLongNoteTail('scratch', 'hcn', 'plugout')).toEqual({});
  });

  it('tells that nothing is judged at the tail of an LN or an HLN', () => {
    for (const kind of ['white', 'scratch'] as const) {
      expect(resolveLongNoteTail(kind, 'ln', 'beatoraja')).toEqual({ judgedTail: false });
      expect(resolveLongNoteTail(kind, 'hln', 'beatoraja')).toEqual({ judgedTail: false });
    }
  });
});
