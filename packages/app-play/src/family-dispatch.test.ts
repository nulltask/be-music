import type { LR2Skin } from '@be-music/skin-lr2';
import { expect, test } from 'vite-plus/test';
import { usesBeatorajaIds, type FamilyDispatchState } from './family-dispatch.ts';

const none: FamilyDispatchState = {
  beatorajaTheme: undefined,
  selectSkin: undefined,
  decideSkin: undefined,
  resultSkin: undefined,
  playSkins: {},
  skinFamilyOverride: 'auto',
};
const skin = (dialect: LR2Skin['dialect']): LR2Skin => ({ dialect }) as LR2Skin;

test('asks for beatoraja’s ids with a theme of it, or an LR2 skin written for it, in use', () => {
  const theme = { ...none, beatorajaTheme: {} as FamilyDispatchState['beatorajaTheme'] };
  expect(usesBeatorajaIds(none)).toBe(false);
  expect(usesBeatorajaIds(theme)).toBe(true);
  expect(usesBeatorajaIds({ ...theme, skinFamilyOverride: 'beatoraja' })).toBe(true);
  expect(usesBeatorajaIds({ ...theme, skinFamilyOverride: 'default' })).toBe(false);

  const lr2 = { ...none, playSkins: { '7': skin('lr2') } } as FamilyDispatchState;
  const written = { ...none, playSkins: { '7': skin('beatoraja') } } as FamilyDispatchState;
  expect(usesBeatorajaIds(lr2)).toBe(false);
  expect(usesBeatorajaIds({ ...lr2, resultSkin: skin('beatoraja') })).toBe(true);
  expect(usesBeatorajaIds(written)).toBe(true);
  expect(usesBeatorajaIds({ ...written, skinFamilyOverride: 'beatoraja' })).toBe(false);
});
