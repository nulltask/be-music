import { describe, expect, test } from 'vite-plus/test';
import { parseBMS } from '../index.ts';

/** The objects of a chart that have a line order: channel, place and line. */
const stamped = (...lines: string[]) =>
  [true, false].map((preserveObjectLines) =>
    parseBMS(lines.join('\n'), { preserveObjectLines })
      .events.filter((event) => event.lr2LineOrder !== undefined)
      .map(({ channel, measure, position, lr2LineOrder }) => [
        channel,
        measure + position[0] / position[1],
        lr2LineOrder,
      ]),
  );

describe("the line order for LR2's first note", () => {
  test('is on the first visible note of the file and the earliest object below its line', () => {
    const expected = [
      ['04', 1, 3],
      ['11', 3, 1],
    ];
    expect(stamped('#00001:01', '#00311:01', '#00201:01', '#00104:01')).toEqual([expected, expected]);
  });

  test('is left out where no such object comes before the first visible note', () => {
    for (const lines of [
      ['#00001:01', '#00111:01', '#00101:01'],
      ['#00311:01', '#00201:01', '#00112:01'],
      ['#00211:01', '#00102:0.5', '#00103:78'],
      ['#00001:01'],
    ])
      expect(stamped(...lines)).toEqual([[], []]);
  });

  test('sees a later line of the same measure', () => {
    const expected = [
      ['01', 1, 1],
      ['11', 1.5, 0],
    ];
    expect(stamped('#00111:0001', '#00101:01')).toEqual([expected, expected]);
  });

  test('follows both channel tables of LR2', () => {
    // `17` is a visible note of a PMS chart only, where the BGM object above `11` comes below it.
    const expected = [
      ['01', 2, 1],
      ['17', 3, 0],
    ];
    expect(stamped('#00317:01', '#00201:01', '#00411:01')).toEqual([expected, expected]);
  });

  test('does not decide which of two objects at one position plays', () => {
    const { events } = parseBMS('#LNTYPE 1\n#00151:0102\n#00151:0300\n#00001:04');
    expect(events.filter(({ lr2LineOrder }) => lr2LineOrder !== undefined)).toHaveLength(2);
    for (const event of events) expect(event).not.toHaveProperty('bmsLineOrder');
  });

  test('takes no line inside control flow', () => {
    expect(stamped('#00311:01', '#RANDOM 1', '#IF 1', '#00201:01', '#ENDIF', '#ENDRANDOM')).toEqual([[], []]);
  });
});
