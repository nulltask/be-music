import { expect, test } from 'vite-plus/test';
import { createInputTokenToChannelsMap, createLaneBindings } from '@be-music/player-engine/lanes';
import { createShiftLetterKeys } from './shift-letter-keys.ts';

const keysOf = (channels: string[], options: Parameters<typeof createLaneBindings>[1] = {}) => {
  const map = createInputTokenToChannelsMap(createLaneBindings(channels, options));
  const rewrite = createShiftLetterKeys(map);
  /** The channels a press of `letter` reaches. */
  return (letter: string) => rewrite([letter]).flatMap((token) => map.get(token) ?? []);
};

const SEVEN_KEYS = ['11', '12', '13', '14', '15', '16', '18', '19'];
const SECOND_SIDE = SEVEN_KEYS.map((channel) => `2${channel[1]}`);

test('a plays the 1P scratch and l the 2P one', () => {
  const single = keysOf(SEVEN_KEYS);
  expect(single('a')).toEqual(['16']);
  expect(single('l')).toEqual([]);

  const double = keysOf([...SEVEN_KEYS, ...SECOND_SIDE]);
  expect(double('a')).toEqual(['16']);
  expect(double('l')).toEqual(['26']);
});

test('l plays the scratch of a single play on the 2P side, whose scratch is on the right Shift', () => {
  const press = keysOf(SEVEN_KEYS, { playSide: '2P' });
  expect(press('l')).toEqual(['16']);
  expect(press('a')).toEqual([]);
});

test('a letter that plays a lane keeps it, and a layout without a scratch gains no key', () => {
  const keyboard = keysOf(['11', '12', '13', '1A', '1B', '1O', '1P', '1Q'], { playVariant: '24' });
  expect(keyboard('a')).toEqual(['11']);
  const nine = keysOf(['11', '12', '13', '14', '15', '22', '23', '24', '25'], { playVariant: '9' });
  expect(nine('a')).toEqual([]);
});

test('leaves the other tokens and Alt combinations alone', () => {
  const rewrite = createShiftLetterKeys(createInputTokenToChannelsMap(createLaneBindings(SEVEN_KEYS)));
  expect(rewrite(['z', 'a'])).toEqual(['z', 'shift-left']);
  expect(rewrite(['a', 'alt', 'alt+a'])).toEqual(['a', 'alt', 'alt+a']);
  expect(rewrite(['shift-left', 'shift'])).toEqual(['shift-left', 'shift']);
});
