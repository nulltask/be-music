import { describe, expect, it, vi } from 'vite-plus/test';
import type { BenchFixtures } from './exports.types.ts';
import { oncePerFixtures } from './once-per-fixtures.ts';

describe('oncePerFixtures', () => {
  const fixturesOf = (tmpDir: string) => ({ tmpDir }) as BenchFixtures;

  it('builds the input on the first call and returns the same one after that', () => {
    const build = vi.fn(({ tmpDir }: BenchFixtures) => ({ tmpDir }));
    const inputOf = oncePerFixtures(build);
    expect(build).not.toHaveBeenCalled();
    const fixtures = fixturesOf('a');
    expect(inputOf(fixtures)).toBe(inputOf(fixtures));
    expect(build).toHaveBeenCalledTimes(1);
  });

  it('keeps one input for each set of fixtures, `undefined` included', () => {
    const build = vi.fn(() => undefined);
    const inputOf = oncePerFixtures(build);
    const fixtures = fixturesOf('a');
    inputOf(fixtures);
    inputOf(fixtures);
    inputOf(fixturesOf('b'));
    expect(build).toHaveBeenCalledTimes(2);
  });
});
