import type { BeMusicSkinChoiceSetting, BeMusicSkinSettingValues } from '@be-music/player-skin-sdk';

export const PEARL = 0xf3fafc;
export const DIM = 0x9bb3c6;
export const CORAL = 0xff7188;

export const COLOR_SCHEME_SETTING = {
  kind: 'choice',
  id: 'colorScheme',
  label: 'Color scheme',
  options: [
    { value: 'mint', label: 'Mint & Gold' },
    { value: 'ember', label: 'Ember' },
    { value: 'sakura', label: 'Sakura' },
    { value: 'glacier', label: 'Glacier' },
  ],
  default: 'mint',
} as const satisfies BeMusicSkinChoiceSetting;

// Keep the note ink and warning colours independent of the light around them.
export const MINT_GOLD = {
  primary: 0x66f5d2,
  secondary: 0xffcf86,
  accent: 0x91a9ff,
  base: 0x050c16,
  panel: 0x0b1c2b,
  selected: 0x123e46,
  subtitle: 0xb7e5df,
  badge: 0x234055,
  control: 0x102335,
  glow: 0x006083,
  halo: 0x293d90,
  haze: 0x103869,
  star: 0xb2e7ff,
  wave: 0x809fff,
  fold: 0x859dff,
};
type Scheme = Readonly<typeof MINT_GOLD>;

// Build the judgment lookup tables once, not on every gameplay frame.
function palette(colors: Scheme) {
  const judges: Record<string, number> = {
    PERFECT: colors.primary,
    GREAT: colors.secondary,
    GOOD: colors.accent,
    BAD: 0xff9eae,
    POOR: CORAL,
  };
  const details = {
    fast: colors.accent,
    slow: colors.secondary,
    just: PEARL,
    ahead: colors.primary,
    behind: CORAL,
    even: PEARL,
  };
  const prism = [colors.primary, PEARL, colors.accent, colors.secondary] as const;
  const outline = { width: 2, color: colors.base, join: 'round' } as const;

  return { ...colors, judges, details, prism, outline };
}

export type HaloPalette = ReturnType<typeof palette>;

const schemes = {
  mint: palette(MINT_GOLD),
  ember: palette({
    primary: 0xff9856,
    secondary: 0xffe282,
    accent: 0xff82b2,
    base: 0x140909,
    panel: 0x291715,
    selected: 0x532b1c,
    subtitle: 0xffd4ab,
    badge: 0x543329,
    control: 0x341e18,
    glow: 0xa33d09,
    halo: 0x932139,
    haze: 0x6b2411,
    star: 0xffe1b5,
    wave: 0xff6274,
    fold: 0xff5875,
  }),
  sakura: palette({
    primary: 0xffccf5,
    secondary: 0xffdaae,
    accent: 0xb99aff,
    base: 0x10091c,
    panel: 0x241631,
    selected: 0x492745,
    subtitle: 0xffd5ef,
    badge: 0x4a3359,
    control: 0x301d40,
    glow: 0x8c296b,
    halo: 0x533593,
    haze: 0x481c69,
    star: 0xffd5ed,
    wave: 0xfa85d4,
    fold: 0xb47aff,
  }),
  glacier: palette({
    primary: 0x76ccff,
    secondary: 0xbbfff5,
    accent: 0xbfadff,
    base: 0x050b1c,
    panel: 0x101e39,
    selected: 0x173962,
    subtitle: 0xc9eaff,
    badge: 0x253f68,
    control: 0x182849,
    glow: 0x116999,
    halo: 0x32399b,
    haze: 0x103e86,
    star: 0xd5f5ff,
    wave: 0x9b98ff,
    fold: 0x9789ff,
  }),
} satisfies Record<(typeof COLOR_SCHEME_SETTING.options)[number]['value'], HaloPalette>;

export function haloPalette(settings?: BeMusicSkinSettingValues): HaloPalette {
  const key = settings?.[COLOR_SCHEME_SETTING.id];
  return typeof key === 'string' && Object.hasOwn(schemes, key)
    ? schemes[key as keyof typeof schemes]
    : schemes[COLOR_SCHEME_SETTING.default];
}
