/**
 * Something a format conversion could not carry over exactly; the output still loads, without that part or with it
 * changed (#1198). A caller that must not convert with such a loss can throw from the handler.
 *
 * - Judging changes: `mine-damage` (the gauge a mine drains), `total` (the gauge's TOTAL), `long-note-mode` (how a long
 *   note is judged), `long-note-overlap` (a long note cut just before the next note on its lane, or a note inside a long
 *   note that plays in the background, where the format holds no other), `stp` (BMS `#STP` stops, which move every later note), `exrank`
 *   (BMS `#EXRANKxx` changes, which the LR2 ruleset judges by), `bpm` (BMS negative or undefined `#BPMxx`, LR2's reverse
 *   scroll, or a negative `#BPM`), `stop` (BMS STOPs without a positive `#STOPxx`, which move every later note 1/192 of a
 *   measure earlier; in BMS output, STOPs that are not a whole number of 1/192 measures, which are rounded),
 *   `control-flow` (branches the output leaves out), `play-mode` (the output plays with other keys, or a note has none and
 *   only sounds), `free-zone` (the FREE ZONEs KaleidBeat judges), `potion` (the gauge a potion restores) and `option`
 *   (what the chart sets with `#OPTION` or `#CHANGEOPTIONxx`).
 * - Presentation changes: `speed` (BMS `SPEED` scroll changes, `#BASEBPM`), `layered-note` (the other sounds of a bmson
 *   note, which BMS plays in the background), `sound-continuation` (bmson `c`, a note that continues its sound slice),
 *   `ln-end-sound` (beatoraja's `up`, a long note's end keysound), `sound-file` (a sound the output no longer finds),
 *   `sound-playback` (the volume, pan, pitch or slice of a sound), `text` (texts shown during the play), `bar-lines`,
 *   `object` (dummy notes and objects no player reads) and the `bga-*` codes.
 * - Nothing in the play changes: `metadata` (what other screens show or play) and `unknown-field` (bmson fields Be-Music
 *   does not read).
 */
export interface ChartExportDiagnostic {
  code:
    | 'bga-layer2'
    | 'bga-extended'
    | 'bga-layer-black-key'
    | 'bga-poor-mode'
    | 'bga-sequence'
    | 'mine-damage'
    | 'total'
    | 'long-note-mode'
    | 'long-note-overlap'
    | 'layered-note'
    | 'stp'
    | 'exrank'
    | 'bpm'
    | 'stop'
    | 'speed'
    | 'sound-continuation'
    | 'ln-end-sound'
    | 'control-flow'
    | 'play-mode'
    | 'free-zone'
    | 'potion'
    | 'option'
    | 'sound-file'
    | 'sound-playback'
    | 'text'
    | 'bar-lines'
    | 'object'
    | 'metadata'
    | 'unknown-field';
  message: string;
}

export type ChartExportDiagnosticHandler = (diagnostic: ChartExportDiagnostic) => void;
