/**
 * KaleidBeat's dummy objects (`Hx`-`Ox`): notes, long notes, mines and potions that are drawn and never judged.
 * KaleidBeat draws one just like the object it copies. Be-Music draws it faint in every skin, as the built-in skins draw
 * a tail nothing is judged at, so the player can tell it from an object to hit or to avoid.
 */

/** How much of its opacity a dummy object keeps. */
export const DUMMY_NOTE_ALPHA = 0.4;

/** The opacity factor of a note or a mine: faint for a dummy, else untouched. */
export function resolveDummyNoteAlpha(note: { readonly dummy?: boolean }): number {
  return note.dummy === true ? DUMMY_NOTE_ALPHA : 1;
}
