import { describe, expect, test } from 'vite-plus/test';
import { readLR2ObjectKind } from './lr2-channels.ts';

const kinds = (pms: boolean, ...channels: string[]) => channels.map((channel) => readLR2ObjectKind(channel, pms));

describe('readLR2ObjectKind', () => {
  test('reads the key lanes and their long notes as visible notes', () => {
    expect(kinds(false, '11', '19', '26', '51', '69')).toEqual(['note', 'note', 'note', 'note', 'note']);
  });

  test('keeps sounds, images, timing, invisible notes and mines as other objects', () => {
    expect(kinds(false, '01', '04', '08', '09', '31', '49', 'D1', 'e9')).toEqual(Array(8).fill('other'));
  });

  test('drops the channels LR2 has no use for, and those it reads apart', () => {
    expect(kinds(false, '02', '03', '10', '20', '60', 'D0', 'E0')).toEqual(Array(7).fill(undefined));
    // Not a hexadecimal digit and a decimal one.
    expect(kinds(false, 'SC', '1A', '0A', 'G1', '1', '111')).toEqual(Array(6).fill(undefined));
  });

  test('reads the free zones and their mine in a PMS chart only', () => {
    expect(kinds(false, '17', '37', '57', 'D7')).toEqual(Array(4).fill(undefined));
    expect(kinds(true, '17', '37', '57', 'D7')).toEqual(['note', 'other', 'note', 'other']);
    // The free zone of the second player is no lane of either.
    expect([...kinds(false, '27', '67'), ...kinds(true, '27', '67')]).toEqual(Array(4).fill(undefined));
  });
});
