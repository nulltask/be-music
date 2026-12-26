// Parser for the `songlist` of a beatoraja music-select skin: the bars of the song list and what is drawn on each.
//
// `liston[i]` / `listoff[i]` are destinations of the bar in slot `i`, while it is the bar under the cursor (slot
// `center`) and while it is not. Everything else (`text`, `level`, `lamp`, …) is placed relative to its bar's
// bottom-left corner. The place in each array is what the entry stands for (`text[2]` a song, `lamp[4]` EASY,
// `label[1]` RANDOM; `JsonSelectSkinObjectLoader`), so an entry that cannot be read leaves a hole.

import { normalizeBeatorajaDestinations, type BeatorajaDestinationGroup } from './destination.ts';
import type { BeatorajaImageId } from './image.ts';
import type { BeatorajaSkin } from '../types.ts';

/** The bar slots of a song list (`BarRenderer.barlength`, `SkinBar.BAR_COUNT`); a skin places as many as it wants of them. */
export const BEATORAJA_SONGLIST_BAR_COUNT = 60;

/** One bar slot. */
export interface BeatorajaSongListSlot {
  /**
   * The `image[]` ids of the bar's images, one per bar value (0 a song, 1 a folder, 2 a table, 3 a course, …): the
   * images of the `imageset[]` that `liston[i]` names. A slot naming a plain image, which beatoraja leaves out, has
   * that one image.
   */
  readonly images: readonly BeatorajaImageId[];
  /** Where the bar is while it is the one under the cursor (`liston[i]`). */
  readonly on: BeatorajaDestinationGroup;
  /** Where it is otherwise (`listoff[i]`). `on`'s place when a skin has none, which beatoraja does not load. */
  readonly off: BeatorajaDestinationGroup;
}

/** The destinations of an array whose places have a meaning: a hole is an entry that is missing or cannot be read. */
export type BeatorajaSongListPlaces = readonly (BeatorajaDestinationGroup | undefined)[];

/** A skin's song list. The destinations but a slot's own are relative to the bar's bottom-left corner. */
export interface BeatorajaSongListLayout {
  /** The bar slots; a hole draws nothing. */
  readonly slots: readonly (BeatorajaSongListSlot | undefined)[];
  /** The slot of the bar under the cursor (`center`, 0 when absent). One without a bar is allowed: nothing marks the cursor. */
  readonly center: number;
  /** The slots that take a click. */
  readonly clickable: readonly number[];
  /** The title, by the bar's status (0 the default, 2 a song, 4 a folder, 6 a table, …). Each names a `text[]`. */
  readonly text: BeatorajaSongListPlaces;
  /** The play level, by the chart's difficulty (0 undefined … 6). Each names a `value[]`. */
  readonly level: BeatorajaSongListPlaces;
  /** The clear lamp, by the lamp's index (0 NO PLAY … 10 MAX). Each names an `image[]`, as the next four do. */
  readonly lamp: BeatorajaSongListPlaces;
  /** The player's lamp while a rival's stands beside it. */
  readonly playerLamp: BeatorajaSongListPlaces;
  /** The rival's lamp. */
  readonly rivalLamp: BeatorajaSongListPlaces;
  /** A course's trophy: 0 bronze, 1 silver, 2 gold. */
  readonly trophy: BeatorajaSongListPlaces;
  /** What a chart has: 0 LN, 1 RANDOM, 2 mines, 3 CN, 4 HCN. */
  readonly label: BeatorajaSongListPlaces;
  /** A folder bar's distribution graph. Names a `graph[]` of a negative `type`. */
  readonly graph?: BeatorajaDestinationGroup;
}

/**
 * Reads a skin's `songlist`; `undefined` without one. `activeOps` are the skin options' ops, which pick among a
 * destination's `if` alternatives as for `destination[]` ({@link normalizeBeatorajaDestinations}).
 */
export function parseBeatorajaSongList(
  skin: BeatorajaSkin,
  activeOps?: ReadonlySet<number>,
): BeatorajaSongListLayout | undefined {
  const { songlist } = skin as { songlist?: unknown };
  if (!isRecord(songlist)) return undefined;
  const place = (entry: unknown): BeatorajaDestinationGroup | undefined =>
    normalizeBeatorajaDestinations([entry], activeOps)[0];
  const places = (list: unknown): BeatorajaSongListPlaces => (Array.isArray(list) ? list.map(place) : []);
  const imagesets = imagesetImages(skin);
  const listOn = places(songlist.liston).slice(0, BEATORAJA_SONGLIST_BAR_COUNT);
  const listOff = places(songlist.listoff);
  const graph = place(songlist.graph);
  return {
    slots: listOn.map((on, index) =>
      on === undefined ? undefined : { images: imagesets.get(String(on.id)) ?? [on.id], on, off: listOff[index] ?? on },
    ),
    center: integerOf(songlist.center) ?? 0,
    clickable: Array.isArray(songlist.clickable)
      ? songlist.clickable.map(integerOf).filter((slot) => slot !== undefined)
      : [],
    text: places(songlist.text),
    level: places(songlist.level),
    lamp: places(songlist.lamp),
    playerLamp: places(songlist.playerlamp),
    rivalLamp: places(songlist.rivallamp),
    trophy: places(songlist.trophy),
    label: places(songlist.label),
    ...(graph !== undefined ? { graph } : {}),
  };
}

/** Each `imageset[]`'s images by its id; the first of an id counts, as in beatoraja's loader. */
function imagesetImages(skin: BeatorajaSkin): ReadonlyMap<string, readonly BeatorajaImageId[]> {
  const out = new Map<string, readonly BeatorajaImageId[]>();
  const { imageset } = skin as { imageset?: unknown };
  if (!Array.isArray(imageset)) return out;
  for (const entry of imageset) {
    if (!isRecord(entry) || !isImageId(entry.id) || !Array.isArray(entry.images)) continue;
    const id = String(entry.id);
    // An image that is no id keeps its place: a bar's value picks by it.
    if (!out.has(id))
      out.set(
        id,
        entry.images.map((image: unknown) => (isImageId(image) ? image : '')),
      );
  }
  return out;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isImageId(value: unknown): value is BeatorajaImageId {
  return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
}

function integerOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : undefined;
}
