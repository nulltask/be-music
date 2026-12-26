// What the skin-options panel shows for an LR2 theme's skins: each skin's `#CUSTOMOPTION`, `#CUSTOMFILE` and
// `#CUSTOMOFFSET` as the panel's options, files and offsets, and the player's picks both ways.

import type { BeatorajaSkinConfig, BeatorajaSkinHeader } from '@be-music/skin-beatoraja';
import {
  informationTypeToPlayVariant,
  LR2_RANDOM_FILE,
  type LR2PlayVariant,
  type LR2Skin,
  type LR2SkinConfig,
} from '@be-music/skin-lr2';
import type { LR2ScreenSkins } from '../services/themes/lr2-skin-config.ts';

/** The rows of the panel for one skin, and what is picked in them. */
export interface LR2SkinOptions {
  readonly header: Pick<BeatorajaSkinHeader, 'property' | 'filepath' | 'offset'>;
  readonly config: BeatorajaSkinConfig;
  readonly fileCandidates: ReadonlyMap<string, readonly string[]>;
}

const NO_OFFSET = { x: 0, y: 0, w: 0, h: 0, r: 0, a: 0 };

/** `skin`'s options for the panel. A file not picked shows as the panel's "(auto)", the skin's own default. */
export function describeLR2SkinOptions(skin: LR2Skin): LR2SkinOptions {
  const options = pickableOptions(skin);
  const files = pickableFiles(skin);
  return {
    header: {
      property: options.map((option) => ({
        name: option.name,
        item: option.labels.map((name, index) => ({ name, op: option.defaultOp + index })),
      })),
      filepath: files.map((file) => ({ name: file.name, path: '' })),
      offset: skin.customOffsets.map(({ id, name, axes }) => ({
        id,
        name,
        x: axes.includes('x'),
        y: axes.includes('y'),
        w: axes.includes('w'),
        h: axes.includes('h'),
        r: axes.includes('r'),
        a: axes.includes('a'),
      })),
    },
    config: {
      option: Object.fromEntries(options.map((option) => [option.name, option.op])),
      file: Object.fromEntries(files.map((file) => [file.name, skin.config?.files?.[file.name] ?? ''])),
      customOffset: Object.fromEntries(
        skin.customOffsets.map(({ id, name }) => [name, { ...NO_OFFSET, ...skin.config?.offsets?.[id] }]),
      ),
    },
    fileCandidates: new Map(files.map((file) => [file.name, [...file.choices, LR2_RANDOM_FILE]])),
  };
}

/** The player's picks in the panel as `skin`'s config: a file on "(auto)" and an axis at 0 say nothing. */
export function readLR2SkinOptions(skin: LR2Skin, config: BeatorajaSkinConfig): LR2SkinConfig {
  const offsets = skin.customOffsets.flatMap(({ id, name, axes }) => {
    const set = axes.flatMap((axis) => {
      const value = config.customOffset?.[name]?.[axis] ?? 0;
      return value !== 0 ? [[axis, value] as const] : [];
    });
    return set.length > 0 ? [[String(id), Object.fromEntries(set)] as const] : [];
  });
  return {
    options: { ...config.option },
    files: Object.fromEntries(Object.entries(config.file ?? {}).filter(([, file]) => file !== '')),
    offsets: Object.fromEntries(offsets),
  };
}

// Two entries of one name share the pick, so the panel shows the first.
const firstOfName = <T extends { readonly name: string }>(entries: readonly T[]) =>
  entries.filter((entry, index) => entries.findIndex(({ name }) => name === entry.name) === index);

const pickableOptions = (skin: LR2Skin) => firstOfName(skin.customOptions);
const pickableFiles = (skin: LR2Skin) => firstOfName(skin.customFiles.filter((file) => file.choices.length > 0));

/** One of the theme's skins with something to pick, under the name of the screen it draws. */
export interface LR2SkinScreen {
  readonly title: string;
  readonly entryPath: string;
  readonly skin: LR2Skin;
}

/** The theme's skins the player can pick something for, each file once, in the order LR2 shows their screens. */
export function listLR2SkinScreens(skins: LR2ScreenSkins): LR2SkinScreen[] {
  const plays = Object.entries(skins.playSkins) as [LR2PlayVariant, LR2Skin | undefined][];
  const screens: LR2SkinScreen[] = [];
  for (const [title, skin] of [
    ['Select', skins.selectSkin],
    ['Decide', skins.decideSkin],
    ...plays.map(([variant, skin]) => [lr2PlaySkinTitle(variant, skin), skin] as const),
    ['Result', skins.resultSkin],
    ['Course result', skins.courseResultSkin],
  ] as const) {
    const entryPath = skin?.origin?.entryPath;
    if (skin === undefined || entryPath === undefined || !hasLR2SkinOptions(skin)) continue;
    if (!screens.some((screen) => screen.entryPath === entryPath)) screens.push({ title, entryPath, skin });
  }
  return screens;
}

export function hasLR2SkinOptions(skin: LR2Skin): boolean {
  return pickableOptions(skin).length > 0 || pickableFiles(skin).length > 0 || skin.customOffsets.length > 0;
}

/** `Play 7K`: the lanes the skin says it is for, or those of the `slot` that borrows it. */
export function lr2PlaySkinTitle(slot: LR2PlayVariant, skin: LR2Skin | undefined): string {
  const variant = informationTypeToPlayVariant(skin?.informationType ?? -1) ?? slot;
  if (variant === 'fp') return 'Play FOOTPEDAL';
  const [keys, battle] = variant.split('-');
  return `Play ${keys}K${battle !== undefined ? ' BATTLE' : ''}`;
}
