import { describe, expect, test } from 'vite-plus/test';
import { parseBmson, resolveBMSControlFlowWithDraws } from '../index.ts';
import { readBmsonConditionalBlocks } from './bmson-conditional.ts';

const DOCUMENT = {
  version: '1.0.0',
  info: { title: 'T', init_bpm: 150, resolution: 240, mode_hint: 'beat-7k' },
  sound_channels: [{ name: 'kick.wav', notes: [{ x: 1, y: 0, l: 0, c: false }] }],
  text_events: [{ y: 0, text: 'Intro' }],
  conditional_blocks: [
    {
      y: 3840,
      branches: [
        { when: 'MISS>=100', sound_channels: [{ name: 'hard.wav', notes: [{ x: 1, y: 3840, l: 0, c: false }] }] },
        { when: 'GAUGE<30', sound_channels: [{ name: 'easy.wav', notes: [{ x: 2, y: 3840, l: 0, c: false }] }] },
        {
          default: true,
          sound_channels: [{ name: 'base.wav', notes: [{ x: 1, y: 3840, l: 0, c: false }] }],
          text_events: [{ y: 3840, text: 'DEFAULT' }],
        },
      ],
    },
  ],
};

const summary = (
  events: ReadonlyArray<{ measure: number; channel: string; value: string }>,
  wav: Record<string, string>,
) =>
  events.map((event) => `${event.measure}:${event.channel}:${event.channel === '99' ? event.value : wav[event.value]}`);

describe('bmson conditional_blocks', () => {
  test('plays the default branches and keeps the others apart, every sound loaded', () => {
    const json = parseBmson(JSON.stringify(DOCUMENT));
    expect(summary(json.events, json.resources.wav)).toEqual(['0:11:kick.wav', '0:99:01', '4:11:base.wav', '4:99:02']);
    expect(json.resources.text).toEqual({ '01': 'Intro', '02': 'DEFAULT' });
    expect(json.events.filter((event) => event.measure === 4).map((event) => event.bmson?.conditional)).toEqual([
      { block: 0, branch: 2 },
      { block: 0, branch: 2 },
    ]);
    expect(json.bmson.conditional?.blocks).toEqual([
      { measure: 4, branches: [{ when: 'MISS>=100' }, { when: 'GAUGE<30' }, { default: true }] },
    ]);
    const alternatives = json.bmson.conditional!.events;
    expect(summary(alternatives, json.resources.wav)).toEqual(['4:11:hard.wav', '4:12:easy.wav']);
    expect(alternatives.map((event) => event.conditional)).toEqual([
      { block: 0, branch: 0 },
      { block: 0, branch: 1 },
    ]);
    expect(json.bmson.conditional!.wavKeys.map((key) => json.resources.wav[key])).toEqual([
      'hard.wav',
      'easy.wav',
      'base.wav',
    ]);
  });

  test('a resolution that keeps every branch tags them all and lists the blocks', () => {
    const json = parseBmson(JSON.stringify(DOCUMENT));
    const all = resolveBMSControlFlowWithDraws(json, [], { conditionalBranches: true });
    expect(all.bmson.conditional).toBeUndefined();
    expect(all.bms.conditionalBlocks).toHaveLength(1);
    const tagged = all.events.filter((event) => event.conditional !== undefined);
    expect(tagged.map((event) => event.conditional!.branch).sort((a, b) => a - b)).toEqual([0, 1, 2, 2]);
    expect(tagged.every((event) => event.measure === 4 && event.conditional!.block === 0)).toBe(true);
    // Without it the chart plays its default branches, untagged.
    const plain = resolveBMSControlFlowWithDraws(json, []);
    expect(plain.bms.conditionalBlocks).toBeUndefined();
    expect(plain.events.some((event) => event.conditional !== undefined)).toBe(false);
    expect(plain.events).toHaveLength(4);
    // The source is left as it was.
    expect(json.bmson.conditional?.events).toHaveLength(2);
  });

  test('FREE ZONE sounds of the document and of a branch take WAV slots of their own', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { title: 'T', init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' },
        sound_channels: [{ name: 'kick.wav', notes: [{ x: 1, y: 0, l: 0, c: false }] }],
        free_zone_channels: [{ name: 'zone-root.wav', notes: [{ x: 8, y: 0, l: 240 }] }],
        conditional_blocks: [
          {
            y: 960,
            branches: [
              {
                when: 'MISS>=1',
                sound_channels: [{ name: 'hard.wav', notes: [{ x: 1, y: 960, l: 0, c: false }] }],
                free_zone_channels: [{ name: 'zone-branch.wav', notes: [{ x: 8, y: 960, l: 240 }] }],
              },
              { default: true },
            ],
          },
        ],
      }),
    );
    expect(Object.values(json.resources.wav).sort()).toEqual([
      'hard.wav',
      'kick.wav',
      'zone-branch.wav',
      'zone-root.wav',
    ]);
    expect(json.bmson.conditional!.wavKeys.map((key) => json.resources.wav[key])).toEqual([
      'hard.wav',
      'zone-branch.wav',
    ]);
  });

  test('reads blocks with a pulse and branches that hold a condition or default', () => {
    expect(
      readBmsonConditionalBlocks({
        conditional_blocks: [
          { y: 960, branches: [{ when: 'COMBO>10' }, { default: true }, { when: 3 }, null] },
          { y: -1, branches: [{ default: true }] },
          { y: 0 },
          { y: 0, branches: [{}] },
          'block',
        ],
      }),
    ).toEqual([
      {
        y: 960,
        branches: [
          { when: 'COMBO>10', fields: { when: 'COMBO>10' } },
          { default: true, fields: { default: true } },
        ],
      },
    ]);
    expect(readBmsonConditionalBlocks({})).toEqual([]);
    expect(readBmsonConditionalBlocks(null)).toEqual([]);
  });
});
