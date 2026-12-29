import { describe, expect, test } from 'vite-plus/test';
import { parseBmson, parseChart, resolveBMSControlFlowWithDraws } from '../index.ts';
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
    expect(alternatives.map((event) => event.bmson?.conditional)).toEqual([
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
    expect(all.prepared?.conditionalBlocks).toHaveLength(1);
    const tagged = all.events.filter((event) => event.prepared?.conditional !== undefined);
    expect(tagged.map((event) => event.prepared!.conditional!.branch).sort((a, b) => a - b)).toEqual([0, 1, 2, 2]);
    expect(tagged.every((event) => event.measure === 4 && event.prepared!.conditional!.block === 0)).toBe(true);
    // Without it the chart plays its default branches, untagged.
    const plain = resolveBMSControlFlowWithDraws(json, []);
    expect(plain.prepared?.conditionalBlocks).toBeUndefined();
    expect(plain.events.some((event) => event.prepared?.conditional !== undefined)).toBe(false);
    expect(plain.events).toHaveLength(4);
    // The source is left as it was.
    expect(json.bmson.conditional?.events).toHaveLength(2);
  });

  test('tags the objects of each branch with its block, in whatever order the document has the blocks', () => {
    const block = (y: number, name: string) => ({
      y,
      branches: [
        { when: 'COMBO>0', sound_channels: [{ name, notes: [{ x: 1, y, l: 0, c: false }] }] },
        { default: true, sound_channels: [{ name: `default-${name}`, notes: [{ x: 2, y, l: 0, c: false }] }] },
      ],
    });
    const document = { ...DOCUMENT, conditional_blocks: [block(2880, 'late.wav'), block(1920, 'early.wav')] };
    const all = resolveBMSControlFlowWithDraws(parseBmson(JSON.stringify(document)), [], { conditionalBranches: true });
    expect(all.prepared?.conditionalBlocks?.map(({ measure }) => measure)).toEqual([2, 3]);
    const tagged = all.events.filter(({ prepared }) => prepared?.conditional !== undefined);
    expect(
      tagged
        .map(({ value, prepared }) => ({ value, tag: prepared!.conditional! }))
        .map(({ value, tag }) => `${tag.block}/${tag.branch} ${all.resources.wav[value]}`)
        .sort((left, right) => (left < right ? -1 : 1)),
    ).toEqual(['0/0 early.wav', '0/1 default-early.wav', '1/0 late.wav', '1/1 default-late.wav']);
  });

  test('Be-Music JSON keeps the branches, and leaves out an object of one that does not say which', () => {
    const json = parseBmson(JSON.stringify(DOCUMENT));
    expect(parseChart(JSON.stringify(json), 'json').bmson.conditional).toEqual(json.bmson.conditional);
    const [untagged, tagged] = json.bmson.conditional!.events;
    delete untagged!.bmson!.conditional;
    expect(parseChart(JSON.stringify(json), 'json').bmson.conditional!.events).toEqual([tagged]);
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
    const at = (y: number, when: string) => ({ y, branches: [{ when }] });
    const conditional_blocks = [at(1920, 'BAD>1'), at(960, 'BAD>2'), at(1920, 'BAD>3')];
    expect(readBmsonConditionalBlocks({ conditional_blocks }).map(({ y, branches }) => [y, branches[0]!.when])).toEqual(
      [
        [960, 'BAD>2'],
        [1920, 'BAD>1'],
        [1920, 'BAD>3'],
      ],
    );
    expect(readBmsonConditionalBlocks({})).toEqual([]);
    expect(readBmsonConditionalBlocks(null)).toEqual([]);
  });
});

test('branches share timing resources without merging their events at equal pulses', () => {
  const chart = parseBmson(
    JSON.stringify({
      ...DOCUMENT,
      bpm_events: [{ y: 0, bpm: 160 }],
      conditional_blocks: [
        {
          y: 960,
          branches: [
            {
              when: 'AUTO==1',
              bpm_events: [
                { y: 960, bpm: 80 },
                { y: 960, bpm: 120 },
              ],
              stop_events: [
                { y: 1200, duration: 120 },
                { y: 1200, duration: 240 },
              ],
              scroll_events: [{ y: 960, rate: 2 }],
            },
            {
              default: true,
              bpm_events: [{ y: 960, bpm: 180 }],
              stop_events: [{ y: 1200, duration: 60 }],
              scroll_events: [{ y: 960, rate: 3 }],
            },
          ],
        },
      ],
    }),
  );
  const all = resolveBMSControlFlowWithDraws(chart, [], { conditionalBranches: true });
  const values = (channel: string, table: Record<string, number>, branch?: number) =>
    all.events
      .filter((e) => e.channel === channel && e.prepared?.conditional?.branch === branch)
      .map((e) => table[e.value]);
  expect(values('08', all.resources.bpm)).toEqual([160]);
  expect(values('08', all.resources.bpm, 0)).toEqual([120]);
  expect(values('08', all.resources.bpm, 1)).toEqual([180]);
  expect(values('09', all.resources.stop, 0)).toEqual([24, 48]);
  expect(values('09', all.resources.stop, 1)).toEqual([12]);
  expect(values('SC', all.resources.scroll, 0)).toEqual([2]);
  expect(values('SC', all.resources.scroll, 1)).toEqual([3]);
});

// The long limit: coverage on CI takes several times as long over this many objects as a plain local run.
test('branches of more objects than a call takes arguments are all kept', () => {
  const count = 130_000;
  const notes = Array.from({ length: count }, (_, y) => ({ x: 1, y, l: 0, c: false }));
  const json = parseBmson(
    JSON.stringify({
      ...DOCUMENT,
      conditional_blocks: [
        { y: 0, branches: [{ when: 'MISS>=100', sound_channels: [{ name: 'a.wav', notes }] }, { default: true }] },
      ],
    }),
  );
  const all = resolveBMSControlFlowWithDraws(json, [], { conditionalBranches: true });
  expect(all.events.filter((event) => event.prepared?.conditional?.branch === 0)).toHaveLength(count);
}, 30_000);
