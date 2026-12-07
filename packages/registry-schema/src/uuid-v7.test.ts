import { describe, expect, it } from 'vite-plus/test';
import { UUID_V7_RANDOM_BYTES, createUUIDv7, readUUIDv7Time } from './uuid-v7.ts';

describe('createUUIDv7', () => {
  it('matches the RFC 9562 Appendix A.6 example', () => {
    // 2022-02-22T19:22:22Z, rand_a 0xCC3, rand_b 0x18C4DC0C0C07398F.
    const random = Uint8Array.of(0x0c, 0xc3, 0x98, 0xc4, 0xdc, 0x0c, 0x0c, 0x07, 0x39, 0x8f);
    expect(createUUIDv7(0x017f22e279b0, random)).toBe('017f22e2-79b0-7cc3-98c4-dc0c0c07398f');
  });

  it('sets the version and variant whatever the random bytes', () => {
    expect(createUUIDv7(0, new Uint8Array(UUID_V7_RANDOM_BYTES).fill(0xff))).toBe(
      '00000000-0000-7fff-bfff-ffffffffffff',
    );
    expect(createUUIDv7(0, new Uint8Array(UUID_V7_RANDOM_BYTES))).toBe('00000000-0000-7000-8000-000000000000');
  });

  it('sorts by time', () => {
    const random = new Uint8Array(UUID_V7_RANDOM_BYTES).fill(0x7f);
    const earlier = createUUIDv7(1_700_000_000_000, random);
    const later = createUUIDv7(1_700_000_000_001, new Uint8Array(UUID_V7_RANDOM_BYTES));
    expect(earlier < later).toBe(true);
  });

  it('refuses bad input', () => {
    expect(() => createUUIDv7(-1, new Uint8Array(10))).toThrow(RangeError);
    expect(() => createUUIDv7(2 ** 48, new Uint8Array(10))).toThrow(RangeError);
    expect(() => createUUIDv7(1.5, new Uint8Array(10))).toThrow(RangeError);
    expect(() => createUUIDv7(0, new Uint8Array(9))).toThrow(RangeError);
  });
});

describe('readUUIDv7Time', () => {
  it('reads back the timestamp and refuses other versions', () => {
    expect(readUUIDv7Time(createUUIDv7(1_700_000_000_123, new Uint8Array(10)))).toBe(1_700_000_000_123);
    expect(readUUIDv7Time('017f22e2-79b0-4cc3-98c4-dc0c0c07398f')).toBeUndefined();
    expect(readUUIDv7Time('017F22E2-79B0-7CC3-98C4-DC0C0C07398F')).toBeUndefined();
  });
});
