import { expect, expectTypeOf, test } from 'vite-plus/test';
import { withoutUndefined, type EveryField } from './every-field.ts';

interface Settings {
  name: string;
  speed?: number;
  muted?: boolean;
}

test('withoutUndefined leaves out the undefined fields alone, and keeps the order of the others', () => {
  const settings = withoutUndefined<Settings>({ muted: false, speed: undefined, name: '' });
  expect(settings).toEqual({ muted: false, name: '' });
  expect(Object.keys(settings)).toEqual(['muted', 'name']);
});

test('EveryField asks for the optional fields too', () => {
  expectTypeOf<EveryField<Settings>>().toEqualTypeOf<{
    name: string;
    speed: number | undefined;
    muted: boolean | undefined;
  }>();
  // @ts-expect-error `muted` is missing.
  const incomplete: EveryField<Settings> = { name: 'a', speed: 1 };
  expect(incomplete).not.toHaveProperty('muted');
});
