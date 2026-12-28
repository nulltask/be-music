/**
 * Loading one entry of a beatoraja theme for a scene: its **scene kit** ({@link BeatorajaSceneKit}), what the beatoraja
 * family draws a select, decide, play or result screen with.
 *
 * A host keeps one {@link BeatorajaSceneKitCaches} and calls {@link loadBeatorajaSceneKit} each time it makes a
 * beatoraja scene:
 *
 * 1. JSON skins return their header and full definition in one load, unless they include a file the player picks. A Lua
 *    skin first returns its header
 *    (`property[]`, `filepath[]`, `offset[]`), whose defaults seed the player's options for the entry
 *    ({@link resolveBeatorajaSkinConfig}). It then runs `main()` with those options to build its `source[]` and
 *    `destination[]`. Options supplied by the host skip the header pass.
 * 2. The skin's `source[]` is resolved against the theme's files (`bundleBeatorajaSources`) and decoded to textures.
 * 3. Its `font[]` is registered.
 *
 * Textures, fonts and options are kept per entry path, so the next scene on the same entry reuses them. When the skin
 * then names other files (another option, or a Lua skin that goes by the result it shows), only the ones the entry has
 * not had yet are loaded (`entry-assets.ts`). Textures are never destroyed (see `textures.ts`): a new theme only forgets
 * them ({@link releaseBeatorajaSceneKitAssets}). The files the theme's skins write are kept for all of its entries, as
 * on beatoraja's disk.
 */

import {
  buildBaseOpSet,
  buildDefaultSkinConfigFiles,
  buildDefaultSkinConfigNumbers,
  buildDefaultSkinConfigOptions,
  bundleBeatorajaSources,
  loadBeatorajaSkin,
  normalizeBeatorajaFonts,
  resolveBeatorajaSkinConditions,
  type BeatorajaLuaRuntimeContext,
  type BeatorajaSkin,
  type BeatorajaSkinConfig,
  type BeatorajaSkinFileEntry,
  type BeatorajaSkinHeader,
  type BeatorajaSourceBundle,
} from '@be-music/skin-beatoraja';
import { beatorajaDifficultyOps } from '@be-music/skin-beatoraja/scene';
import type { BeatorajaSkinAudio } from './audio.ts';
import {
  createBeatorajaEntryAssets,
  loadBeatorajaEntryFonts,
  loadBeatorajaEntryTextures,
  releaseBeatorajaEntryAssets,
  type BeatorajaEntryAssets,
} from './entry-assets.ts';
import type { BeatorajaFontCache } from './fonts.ts';
import type { BeatorajaTextureCache } from './textures.ts';

/** One entry of a beatoraja theme, loaded for a scene. */
export interface BeatorajaSceneKit {
  /** The parsed skin of the entry (`header.type` matching the scene). */
  readonly skin: BeatorajaSkin;
  readonly textures: BeatorajaTextureCache;
  readonly fonts?: BeatorajaFontCache;
  /** The player's picks for the skin's options (`property[]`). */
  readonly skinConfig?: BeatorajaSkinConfig;
  /** The theme's files: the Lua `main_state.audio_*` sounds and the theme's path-only system sounds are read from them. */
  readonly files: ReadonlyMap<string, BeatorajaSkinFileEntry>;
}

/** What a host keeps between scene kit loads, mostly keyed by the entry's path (`BeatorajaSkinEntry.entryPath`). */
export interface BeatorajaSceneKitCaches {
  /** The textures of the entry as last loaded. Never destroyed: see `textures.ts`. */
  readonly textures: Map<string, BeatorajaTextureCache>;
  /** The fonts of the entry as last loaded. */
  readonly fonts: Map<string, BeatorajaFontCache>;
  /** Every picture and font each entry has loaded, for a load that names other files than the last one. */
  readonly entryAssets: Map<string, BeatorajaEntryAssets>;
  /**
   * The player's options: seeded from the entry's header on its first load, then replaced by the host when the player
   * changes them (an options panel, a skin's own button). A select skin and a play skin keep their own.
   */
  readonly skinConfigs: Map<string, BeatorajaSkinConfig>;
  /**
   * What the theme's skins have written, by the path they used: a skin finds a state it keeps in a file again when its
   * screen comes back, and one entry reads what another wrote (`LoadBeatorajaSkinOptions.writtenFiles`).
   */
  readonly writtenFiles: Map<string, string>;
}

/** Empty caches for {@link loadBeatorajaSceneKit}. */
export function createBeatorajaSceneKitCaches(): BeatorajaSceneKitCaches {
  return {
    textures: new Map(),
    fonts: new Map(),
    entryAssets: new Map(),
    skinConfigs: new Map(),
    writtenFiles: new Map(),
  };
}

/**
 * Forgets the decoded textures and the files the skins wrote and disposes the registered fonts, for a new theme. The
 * textures are dropped, not destroyed (see `textures.ts`), and the fonts leave `document.fonts` and Pixi's bitmap-font
 * cache. The player's options stay, as they are kept by entry path.
 */
export function releaseBeatorajaSceneKitAssets(caches: BeatorajaSceneKitCaches): void {
  caches.textures.clear();
  caches.writtenFiles.clear();
  for (const fonts of caches.fonts.values()) fonts.dispose();
  caches.fonts.clear();
  for (const assets of caches.entryAssets.values()) releaseBeatorajaEntryAssets(assets);
  caches.entryAssets.clear();
}

/**
 * The options an entry starts with: each `property[]`'s default item, each `filepath[]`'s default file, each `number[]`'s
 * default, no timing offset and no custom offsets. The default file is matched against the theme's files, so the author's default wins over the
 * first file a wildcard sorts to (ModernChic's `key` filepath would otherwise pick `#default.png` over `harf.png`).
 */
export function defaultBeatorajaSkinConfig(
  header: BeatorajaSkinHeader,
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>,
  entryPath: string,
): BeatorajaSkinConfig {
  const file = buildDefaultSkinConfigFiles(header, files, entryPath);
  // `customOffset` starts empty (an options panel zero-fills each slot when it is built), so a kept config and one the
  // panel sends back have the same keys.
  return {
    offset: 0,
    option: buildDefaultSkinConfigOptions(header),
    file,
    customOffset: {},
    customNumber: buildDefaultSkinConfigNumbers(header),
  };
}

/**
 * The player's options for an entry: the kept ones, or the defaults of its header ({@link defaultBeatorajaSkinConfig}),
 * kept from then on. The returned object is the kept one.
 */
export function resolveBeatorajaSkinConfig(
  caches: Pick<BeatorajaSceneKitCaches, 'skinConfigs'>,
  entryPath: string,
  header: BeatorajaSkinHeader,
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>,
): BeatorajaSkinConfig {
  let config = caches.skinConfigs.get(entryPath);
  if (config === undefined) {
    config = defaultBeatorajaSkinConfig(header, files, entryPath);
    caches.skinConfigs.set(entryPath, config);
  }
  return config;
}

/** What {@link createBeatorajaSkinLoadContext} builds the load-time `main_state` from. */
export interface BeatorajaSkinLoadContextOptions {
  /** The chart's `#DIFFICULTY` (1 BEGINNER … 5 INSANE); `DIFFICULTY_UNDEFINED` without one. */
  readonly difficulty?: number;
  /** The options the skin is loaded with; their ops are lit. */
  readonly skinConfig: BeatorajaSkinConfig;
  /**
   * What the screen the skin is loaded for can already tell (`createBeatorajaDecideLoadState`,
   * `createBeatorajaResultLoadState`); without it every number, text and op but the ones above reads its default.
   */
  readonly state?: BeatorajaLuaRuntimeContext;
  /** Plays the Lua `main_state.audio_play` / `audio_loop` / `audio_stop` sounds; without one they do nothing. */
  readonly skinAudio?: BeatorajaSkinAudio;
}

/**
 * The `main_state` a skin sees while its `main()` runs, for skins that work values out at load time. ModernChic's
 * decide and result skins, for one, look up a colour by `main_state.option(DIFFICULTY*)` and fail to load when no
 * difficulty op is lit. It lights the chart's difficulty ops (`beatorajaDifficultyOps`) and the options' ops, routes
 * the Lua sounds to `skinAudio`, and reads everything else from `state`.
 */
export function createBeatorajaSkinLoadContext(options: BeatorajaSkinLoadContextOptions): BeatorajaLuaRuntimeContext {
  const ops = new Set(buildBaseOpSet(options.skinConfig.option));
  for (const op of beatorajaDifficultyOps(options.difficulty)) ops.add(op);
  const { skinAudio: audio, state } = options;
  return {
    ...state,
    option: (id) => ops.has(id) || state?.option?.(id) === true,
    audioPlay: audio === undefined ? undefined : (path, vol) => audio.play(path, vol),
    audioLoop: audio === undefined ? undefined : (path, vol) => audio.loop(path, vol),
    audioStop: audio === undefined ? undefined : (path) => audio.stop(path),
  };
}

/** What {@link loadBeatorajaSceneKit} loads and how. */
export interface LoadBeatorajaSceneKitOptions {
  /** The theme's files (`BeatorajaThemeBundle.files`). */
  readonly files: ReadonlyMap<string, BeatorajaSkinFileEntry>;
  /** The entry to load (`BeatorajaSkinEntry.entryPath`); the caches are keyed by it. */
  readonly entryPath: string;
  readonly caches: BeatorajaSceneKitCaches;
  /**
   * The options to load the skin with. A Lua skin needs a header pass when these are omitted to seed the kept
   * options ({@link resolveBeatorajaSkinConfig}).
   */
  readonly skinConfig?: BeatorajaSkinConfig;
  /**
   * The `main_state` the skin sees while its `main()` runs ({@link createBeatorajaSkinLoadContext}), made from the
   * options it is loaded with. Only the load with options gets it; without one `main_state` reads its defaults.
   */
  readonly runtimeContext?: (skinConfig: BeatorajaSkinConfig) => BeatorajaLuaRuntimeContext;
  /**
   * Make the textures again even when the skin names the same files as the last time, trying again the ones that could
   * not be decoded. Other files are loaded without it.
   */
  readonly reloadTextures?: boolean;
  /** Called with the resolved `source[]` when the textures are made for it, for the host's log. */
  readonly onSources?: (sources: BeatorajaSourceBundle) => void;
  /** Called when the fonts are made for the skin's `font[]`, with how many it declares, for the host's log. */
  readonly onFonts?: (fonts: BeatorajaFontCache, declared: number) => void;
}

/** A loaded scene kit: the fonts are registered and the options are the ones the skin was loaded with. */
export interface LoadedBeatorajaSceneKit extends BeatorajaSceneKit {
  readonly fonts: BeatorajaFontCache;
  readonly skinConfig: BeatorajaSkinConfig;
}

/**
 * The outcome of {@link loadBeatorajaSceneKit}: the kit with the entry's header (for an options panel), or why it could
 * not be loaded: `stage` says whether the header pass or the skin itself failed.
 */
export type LoadBeatorajaSceneKitResult =
  | { readonly ok: true; readonly kit: LoadedBeatorajaSceneKit; readonly header: BeatorajaSkinHeader }
  | { readonly ok: false; readonly stage: 'header' | 'skin'; readonly message: string };

/** Loads one entry of a beatoraja theme as a scene kit. See the module comment. */
export async function loadBeatorajaSceneKit(
  options: LoadBeatorajaSceneKitOptions,
): Promise<LoadBeatorajaSceneKitResult> {
  const { files, entryPath, caches } = options;
  const { writtenFiles } = caches;
  let header: BeatorajaSkinHeader | undefined;
  let load: ReturnType<typeof loadBeatorajaSkin> | undefined;
  let skinConfig = options.skinConfig;
  if (skinConfig === undefined) {
    // The header pass picks up the skin's `property[]` schema; the second pass re-runs `main()` with the option picks so
    // dynamic `source[]` / `destination[]` populate.
    const headerLoad = loadBeatorajaSkin({ entryPath, files, writtenFiles });
    if (!headerLoad.ok) return { ok: false, stage: 'header', message: headerLoad.error.message };
    header = headerLoad.header;
    skinConfig = resolveBeatorajaSkinConfig(caches, entryPath, header, files);
    if (headerLoad.format === 'json' && headerLoad.needsOptions !== true) load = headerLoad;
  }
  const runtimeContext = options.runtimeContext?.(skinConfig);
  load ??= loadBeatorajaSkin({
    entryPath,
    files,
    skinConfig,
    writtenFiles,
    ...(runtimeContext === undefined ? {} : { runtimeContext }),
  });
  if (!load.ok || !load.skin) {
    return { ok: false, stage: 'skin', message: load.ok ? 'skin payload missing' : load.error.message };
  }
  // The header pass of a JSON skin is its only one: its conditional parts wait for the options it has just seeded.
  const skin = load.format === 'json' ? resolveBeatorajaSkinConditions(load.skin, skinConfig.option) : load.skin;

  let assets = caches.entryAssets.get(entryPath);
  if (assets === undefined) {
    assets = createBeatorajaEntryAssets();
    caches.entryAssets.set(entryPath, assets);
  }
  // The options and, for a Lua skin, the state it is loaded with can alter `source[]`, so it is resolved on every load.
  const sources = bundleBeatorajaSources({
    files,
    entryPath,
    sources: (skin.source ?? []) as unknown as ReadonlyArray<Readonly<Record<string, unknown>>>,
    filepathSchema: skin.filepath,
    // The options' `filepath[]` picks choose the files of the wildcards they name: on the first load, the header's
    // default file of each.
    filepathOverrides: skinConfig.file,
  });
  const keptTextures = options.reloadTextures === true ? undefined : caches.textures.get(entryPath);
  const textures = await loadBeatorajaEntryTextures(assets, keptTextures, sources, options.onSources);
  caches.textures.set(entryPath, textures);

  // TTFS are small and a registered FontFace outlives every scene anyway, so fonts are kept per entry as textures are.
  const keptFonts = caches.fonts.get(entryPath);
  const declared = normalizeBeatorajaFonts(skin.font);
  const fonts = await loadBeatorajaEntryFonts(assets, keptFonts, { files, entryPath, declared });
  if (fonts !== keptFonts) options.onFonts?.(fonts, declared.length);
  caches.fonts.set(entryPath, fonts);

  return { ok: true, kit: { skin, textures, fonts, skinConfig, files }, header: header ?? load.header };
}
