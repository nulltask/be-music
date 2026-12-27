/**
 * The textures and fonts of one entry of a beatoraja theme across its loads. What a skin names in `source[]` and `font[]`
 * can differ from one load to the next: the player's options pick other files, and a Lua skin's `main()` can go by the
 * result it is loaded for or by chance. The assets are therefore kept with what they were loaded from, and a load that
 * names others takes what it can from the ones the entry has had and loads the rest.
 *
 * What an entry no longer names stays until its theme goes, as a screen may still draw with it and may ask for it again.
 * That is bounded by the theme: an entry loads each picture at most once per source id, and each font once per
 * declaration, however often its options change.
 */

import type { BeatorajaFontElement, BeatorajaSkinFileEntry, BeatorajaSourceBundle } from '@be-music/skin-beatoraja';
import type { Texture } from 'pixi.js';
import { loadBeatorajaFonts, type BeatorajaFontCache } from './fonts.ts';
import { loadBeatorajaTexturesFromBundle, type BeatorajaTextureCache } from './textures.ts';

/** What one entry has loaded so far. */
export interface BeatorajaEntryAssets {
  /** The textures last made, with the source ids and files they were made for. */
  textures: { readonly key: string; readonly cache: BeatorajaTextureCache } | undefined;
  /** Every picture the entry has decoded, or is decoding, by source id and file. */
  readonly decoded: Map<string, Promise<Texture | undefined>>;
  /** The fonts last made, with the declarations they were made for. */
  fonts: { readonly key: string; readonly cache: BeatorajaFontCache } | undefined;
  /** Every font the entry has registered, by its declaration. */
  readonly registered: Map<string, BeatorajaFontCache>;
}

/** The assets of an entry before its first load. */
export function createBeatorajaEntryAssets(): BeatorajaEntryAssets {
  return { textures: undefined, decoded: new Map(), fonts: undefined, registered: new Map() };
}

/**
 * The textures of `sources`: `kept`, when they were made for the same ids and files, else others, for which only the
 * pictures the entry has not had yet are decoded. `onSources` is called before others are made.
 */
export async function loadBeatorajaEntryTextures(
  assets: BeatorajaEntryAssets,
  kept: BeatorajaTextureCache | undefined,
  sources: BeatorajaSourceBundle,
  onSources?: (sources: BeatorajaSourceBundle) => void,
): Promise<BeatorajaTextureCache> {
  const key = JSON.stringify(sources.assets.map(({ id, path }) => [id, path]));
  if (kept !== undefined && kept === assets.textures?.cache && key === assets.textures.key) return kept;
  onSources?.(sources);
  const cache = await loadBeatorajaTexturesFromBundle(sources, assets.decoded);
  assets.textures = { key, cache };
  return cache;
}

/**
 * The fonts of `declared`: `kept`, when they were made for the same declarations, else others, for which only the fonts
 * the entry has not declared before are registered.
 */
export async function loadBeatorajaEntryFonts(
  assets: BeatorajaEntryAssets,
  kept: BeatorajaFontCache | undefined,
  options: {
    readonly files: ReadonlyMap<string, BeatorajaSkinFileEntry>;
    readonly entryPath: string;
    readonly declared: readonly BeatorajaFontElement[];
  },
): Promise<BeatorajaFontCache> {
  const { files, entryPath, declared } = options;
  const key = JSON.stringify(declared);
  if (kept !== undefined && kept === assets.fonts?.cache && key === assets.fonts.key) return kept;
  const { registered } = assets;
  const added = declared.filter((font) => !registered.has(JSON.stringify(font)));
  if (added.length > 0) {
    const loaded = await loadBeatorajaFonts({ files, entryPath, fonts: added });
    for (const font of added) registered.set(JSON.stringify(font), loaded);
  }
  const cache = joinFontCaches(new Map(declared.map((font) => [font.id, registered.get(JSON.stringify(font))!])));
  assets.fonts = { key, cache };
  return cache;
}

/** Unregisters every font the entry has had and forgets its pictures. */
export function releaseBeatorajaEntryAssets(assets: BeatorajaEntryAssets): void {
  for (const fonts of assets.registered.values()) fonts.dispose();
  assets.registered.clear();
  assets.decoded.clear();
}

/** One cache over the fonts of several, each font id read from its own. */
function joinFontCaches(byId: ReadonlyMap<BeatorajaFontElement['id'], BeatorajaFontCache>): BeatorajaFontCache {
  return {
    family: (id) => byId.get(id)?.family(id),
    kind: (id) => byId.get(id)?.kind(id),
    values: () => [...byId].flatMap(([id, fonts]) => fonts.values().filter((font) => font.id === id)),
    dispose: () => {
      for (const fonts of byId.values()) fonts.dispose();
    },
  };
}
