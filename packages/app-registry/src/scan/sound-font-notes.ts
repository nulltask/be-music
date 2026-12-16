import type { BMDSoundDefinition } from '@be-music/chart-model';

/**
 * What of a `.bmd` sound definition decides the font's samples it plays: its instrument (`P` or `D`, and `B`), its
 * note (`N`) and its velocity (`V`), written as a definition (`P48 B16 N65 V70`), which `parseBMDSoundDefinition`
 * reads back. The rest (gate, pan, curves, controllers) changes how the samples sound, not which ones play, so two
 * definitions that differ only there give the same text. The prepare job keeps the parts of a chart's own SoundFont
 * these play (`web-sound-fonts.ts`).
 */
export function soundFontNoteOf(definition: BMDSoundDefinition): string {
  const instrument = definition.drum ? 'D' : `P${definition.program ?? 0}`;
  const velocity = definition.velocity === undefined ? '' : ` V${definition.velocity}`;
  return `${instrument} B${definition.bank} N${definition.note}${velocity}`;
}
