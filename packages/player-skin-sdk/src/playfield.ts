/**
 * Playfield rectangle for the no-skin lane geometry. Coordinates come from LR2's default 7K skin so LR2 skins and the
 * built-in default family share the same note-position contract while their chrome stays separate. Kept free of any
 * renderer import so the skin SDK's layout helpers can use it.
 */
export const PLAYFIELD = { x: 33, y: 0, w: 194, judgementY: 321 } as const;

/**
 * How the built-in skins draw a FREE ZONE (`BeMusicFreeZone`): a pale band over its lane, `fillAlpha` white, with an
 * `edgeAlpha` line `edgeWidth` pixels tall at its start and its end. Not a long note: the scratch notes inside it are
 * the notes to play.
 */
export const FREE_ZONE_LOOK = { color: 0xffffff, fillAlpha: 0.22, edgeAlpha: 0.8, edgeWidth: 2 } as const;
