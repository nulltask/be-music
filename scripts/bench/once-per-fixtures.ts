import type { BenchFixtures } from './exports.types.ts';

/**
 * Builds an input from the fixtures on the first call and returns the same one after that. The runner calls a case once
 * before it starts timing, so what `build` costs is not measured, and a run without the case does not pay for it.
 */
export function oncePerFixtures<T>(build: (fixtures: BenchFixtures) => T): (fixtures: BenchFixtures) => T {
  const built = new WeakMap<BenchFixtures, { value: T }>();
  return (fixtures) => {
    let entry = built.get(fixtures);
    if (entry === undefined) built.set(fixtures, (entry = { value: build(fixtures) }));
    return entry.value;
  };
}
