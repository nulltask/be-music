export { loadSoundBank, type SoundBank } from './sound-bank.ts';
export {
  BMD_HEADROOM_DB,
  BMD_TICKS_PER_WHOLE_NOTE,
  bmdTickSeconds,
  curveValueAt,
  renderBMDSound,
  type RenderBMDSoundOptions,
  type SynthesizedSound,
} from './render.ts';
export { MIDI_FILE_MAX_SECONDS, renderMIDIFile, type RenderMIDIFileOptions } from './midi.ts';
export { DEFAULT_SOUND_FONT, type DefaultSoundFont } from './default-sound-font.ts';
export {
  compressSoundBank,
  soundFontVorbisFFmpegArgs,
  type CompressedSoundBank,
  type CompressSoundBankOptions,
  type SoundBankSampleEncoder,
} from './compress.ts';
export type { SoundBankTrim } from './trim.ts';
