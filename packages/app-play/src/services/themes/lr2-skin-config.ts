// What the player picked for the LR2 theme's skins: persistence per skin file across reloads, and reading a theme's
// skins with it.

import { readLR2SkinWithConfig, type LR2PlaySkinMap, type LR2PlayVariant, type LR2Skin } from '@be-music/skin-lr2';
import type { LR2SkinConfig } from '@be-music/skin-lr2';
import { LOCAL_STORAGE } from '../../player-storage.ts';
import { SharedMap } from '../../shared-store.ts';
import { storageKey } from '../library-owner.ts';

const STORAGE_KEY = 'be-music.lr2-skin-config';
/** The stored map's revision, `0` while the shape is still being defined. Any other stamp is unreadable. */
const STORAGE_VERSION = LOCAL_STORAGE[STORAGE_KEY].document.version;

const OFFSET_AXES = ['x', 'y', 'w', 'h', 'r', 'a'] as const;

/** The player's picks per skin file, by {@link lr2SkinConfigKey}. */
export type StoredLR2SkinConfigs = Map<string, LR2SkinConfig>;

/** What a skin file's picks are kept under: its path from LR2's own folder on, however the theme was dropped. */
export function lr2SkinConfigKey(entryPath: string): string {
  const lower = entryPath.toLowerCase();
  const start = lower.lastIndexOf('lr2files/');
  return start >= 0 ? lower.slice(start) : lower;
}

function recordOf<T>(value: unknown, read: (entry: unknown) => T | undefined): Record<string, T> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const entries = Object.entries(value).flatMap(([name, entry]) => {
    const kept = read(entry);
    return kept === undefined ? [] : [[name, kept] as const];
  });
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

const finiteNumber = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

/** `config` without what is not a pick, or `undefined` when nothing is left. */
function readConfig(config: unknown): LR2SkinConfig | undefined {
  if (typeof config !== 'object' || config === null) return undefined;
  const stored = config as { options?: unknown; files?: unknown; offsets?: unknown };
  const options = recordOf(stored.options, finiteNumber);
  const files = recordOf(stored.files, (value) => (typeof value === 'string' && value !== '' ? value : undefined));
  const offsets = recordOf(stored.offsets, (value) => {
    const axes = recordOf(value, finiteNumber);
    const kept = OFFSET_AXES.flatMap((axis) => (axes?.[axis] ? [[axis, axes[axis]] as const] : []));
    return kept.length > 0 ? Object.fromEntries(kept) : undefined;
  });
  if (options === undefined && files === undefined && offsets === undefined) return undefined;
  return {
    ...(options !== undefined ? { options } : {}),
    ...(files !== undefined ? { files } : {}),
    ...(offsets !== undefined ? { offsets } : {}),
  };
}

/** Parses stored picks. What is no pick is dropped; the skin checks the rest against what it declares as it is read. */
export function parseStoredLR2SkinConfigs(raw: string | null | undefined): StoredLR2SkinConfigs {
  const configs: StoredLR2SkinConfigs = new Map();
  if (!raw) return configs;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return configs;
  }
  if (typeof parsed !== 'object' || parsed === null) return configs;
  const { version, skins } = parsed as { version?: unknown; skins?: unknown };
  if (version !== STORAGE_VERSION || typeof skins !== 'object' || skins === null) return configs;
  for (const [key, entry] of Object.entries(skins)) {
    const config = readConfig(entry);
    if (config !== undefined) configs.set(key, config);
  }
  return configs;
}

/** Serializes the picks as `{ version: 0, skins: { [skinFile]: { options, files, offsets } } }`. */
export function serializeStoredLR2SkinConfigs(configs: ReadonlyMap<string, LR2SkinConfig>): string {
  return JSON.stringify({ version: STORAGE_VERSION, skins: Object.fromEntries(configs) });
}

/** Records the picks of the skin file at `entryPath`; picks that say nothing remove its entry. */
export function setStoredLR2SkinConfig(configs: StoredLR2SkinConfigs, entryPath: string, config: LR2SkinConfig): void {
  const kept = readConfig(config);
  if (kept === undefined) configs.delete(lr2SkinConfigKey(entryPath));
  else configs.set(lr2SkinConfigKey(entryPath), kept);
}

/** The picks for every skin file, the themes not mounted included, as this browser keeps them. */
export function storedLR2SkinConfigs(): SharedMap<LR2SkinConfig> {
  return new SharedMap({
    key: storageKey(STORAGE_KEY),
    storage: () => window.localStorage,
    parse: parseStoredLR2SkinConfigs,
    serialize: serializeStoredLR2SkinConfigs,
  });
}

/** A theme's skins by screen. */
export interface LR2ScreenSkins {
  readonly playSkins: LR2PlaySkinMap;
  readonly selectSkin?: LR2Skin | undefined;
  readonly decideSkin?: LR2Skin | undefined;
  readonly resultSkin?: LR2Skin | undefined;
  readonly courseResultSkin?: LR2Skin | undefined;
}

type LR2SkinResources = NonNullable<LR2Skin['resources']>;

/**
 * `skins` with the player's picks. Only the skins `changed` names (all without it) and those that continue the images of
 * one read again are read again. `random` draws the files on `RANDOM`.
 */
export function configureLR2Skins(
  skins: LR2ScreenSkins,
  configs: ReadonlyMap<string, LR2SkinConfig>,
  random: () => number,
  changed?: (skin: LR2Skin) => boolean,
): LR2ScreenSkins {
  const configure = (skin: LR2Skin | undefined, previous: LR2SkinResources | undefined): LR2Skin | undefined => {
    if (skin?.origin === undefined) return skin;
    const config = configs.get(lr2SkinConfigKey(skin.origin.entryPath));
    const picked =
      changed !== undefined
        ? changed(skin)
        : config !== undefined || skin.config !== undefined || skin.customFiles.some((file) => file.random);
    if (!picked && sameResources(skin.origin.inherited, previous)) return skin;
    return readLR2SkinWithConfig(skin, config ?? {}, {
      random,
      ...(previous !== undefined ? { resources: previous } : {}),
    });
  };
  // Each screen continues the images of the one LR2 shows before it.
  const selectSkin = configure(skins.selectSkin, undefined);
  const decideSkin = configure(skins.decideSkin, selectSkin?.resources);
  const beforePlay = decideSkin?.resources ?? selectSkin?.resources;
  const playSkins: LR2PlaySkinMap = {};
  for (const variant of Object.keys(skins.playSkins) as LR2PlayVariant[]) {
    playSkins[variant] = configure(skins.playSkins[variant], beforePlay);
  }
  const resultSkin = configure(skins.resultSkin, playSkins['7']?.resources ?? beforePlay);
  const courseResultSkin = configure(skins.courseResultSkin, resultSkin?.resources);
  return { playSkins, selectSkin, decideSkin, resultSkin, courseResultSkin };
}

function sameResources(left: LR2SkinResources | undefined, right: LR2SkinResources | undefined): boolean {
  const same = (a: readonly string[] = [], b: readonly string[] = []) =>
    a.length === b.length && a.every((path, index) => path === b[index]);
  return same(left?.images, right?.images) && same(left?.fonts, right?.fonts);
}
