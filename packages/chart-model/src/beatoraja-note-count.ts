import type { ResolvedNote } from './resolved-notes.ts';

/**
 * How many notes beatoraja counts a resolved note as: 2 for a CN or HCN, whose end is judged on its own, else 1.
 * KaleidBeat's HLN, which beatoraja does not know, has no end to count, as an LN. beatoraja drops FREE ZONE (`17` /
 * `27`), and reads no KaleidBeat zone object either, so both are 0 and the taps inside a judged zone are plain notes.
 *
 * What follows beatoraja's counts reads this: the main BPM, and the beatoraja skins' note counts, densities and note
 * graph. The notes a play judges are counted by `isCountedNote`.
 */
export function countBeatorajaNote(note: Pick<ResolvedNote, 'kind' | 'lnMode' | 'freeZone' | 'judgedZone'>): 0 | 1 | 2 {
  if (note.freeZone === true || note.judgedZone === true) return 0;
  return note.kind === 'ln' && (note.lnMode === 2 || note.lnMode === 3) ? 2 : 1;
}
