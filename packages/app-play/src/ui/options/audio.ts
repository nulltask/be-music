// The Options dialog's Audio folder: the volumes, "Play in silent mode", loudness normalization and its offset, the output
// buffer, latency compensation, and the Compressor folder. It is built with the dialog as `this` (`OptionsDialog`).
import { LOUDNESS_OFFSET_MAX_DB, setMasterVolume, supportsSystemAudioSession } from '@be-music/player-browser/audio';
import { selectBinding } from '../../pane-controls.ts';
import { storeVolumes } from '../../services/settings.ts';
import { onPlayerLangChange, playerLang } from '../../player-copy.ts';
import { SILENT_MODE_STRINGS, mountStartSilentModeOption } from '../../silent-mode-playback.ts';
import type { OptionsDialog } from './index.ts';
/**
 * Volumes (master over every sound, then the keysound / BGM balance; all three apply live and are remembered for the
 * next visit), then loudness normalization (the next play only; off until turned on) and its offset, then the compressor: the master switch, the
 * split-mode stage toggles, and every compressor's parameters.
 */
export function buildAudioFolder(this: OptionsDialog): void {
  const rememberVolumes = () =>
    storeVolumes({
      masterVolume: this.guiState.masterVolume,
      muted: this.guiState.muted,
      keyVolume: this.guiState.keyVolume,
      bgmVolume: this.guiState.bgmVolume,
    });
  const onVolumeChange = (channel: 'key' | 'bgm') => (value: number) => {
    this.gameplayView?.setAudioVolume(channel, value / 100);
    rememberVolumes();
  };
  this.place('muted')
    .addBinding(this.guiState, 'muted', { label: 'Mute' })
    .on('change', ({ value }) => {
      setMasterVolume(value ? 0 : this.guiState.masterVolume / 100);
      rememberVolumes();
    });
  this.place('masterVolume')
    .addBinding(this.guiState, 'masterVolume', { label: 'Master (%)', min: 0, max: 100, step: 1 })
    .on('change', ({ value }) => {
      setMasterVolume(this.guiState.muted ? 0 : value / 100);
      rememberVolumes();
    });
  this.place('keyVolume')
    .addBinding(this.guiState, 'keyVolume', { label: 'Key sound (%)', min: 0, max: 100, step: 1 })
    .on('change', (event) => onVolumeChange('key')(event.value));
  this.place('bgmVolume')
    .addBinding(this.guiState, 'bgmVolume', { label: 'BGM (%)', min: 0, max: 100, step: 1 })
    .on('change', (event) => onVolumeChange('bgm')(event.value));
  // Safari / iOS only (`navigator.audioSession`): elsewhere web audio has no silent switch to get past, so the row is
  // left out rather than shown disabled.
  if (supportsSystemAudioSession()) {
    const strings = SILENT_MODE_STRINGS[playerLang()];
    this.silentMode.controller = this.place('playInSilentMode')
      .addBinding(this.guiState, 'playInSilentMode', { label: SILENT_MODE_STRINGS.en.label })
      .on('change', ({ value }) => this.silentMode.set(value));
    const silentNote = { note: strings.note };
    const noteBinding = this.place('silentModeNote').addBinding(silentNote, 'note', {
      label: 'Silent switch',
      readonly: true,
      multiline: true,
      rows: 3,
    });
    // The same setting on the start card, so it can be chosen before the first sound.
    const startSection = document.querySelector<HTMLElement>('#start-silent-mode');
    if (startSection !== null) {
      this.silentMode.startOption = mountStartSilentModeOption({
        section: startSection,
        strings,
        checked: this.guiState.playInSilentMode,
        onChange: (value) => this.silentMode.set(value),
      });
    }
    onPlayerLangChange(() => {
      const next = SILENT_MODE_STRINGS[playerLang()];
      silentNote.note = next.note;
      noteBinding.refresh();
      this.silentMode.startOption?.setStrings(next);
    });
  }
  this.place('loudnessNormalization').addBinding(this.guiState, 'loudnessNormalization', {
    label: 'Loudness normalization (next play)',
  });
  this.loudnessOffsetController = this.place('loudnessOffsetDb').addBinding(this.guiState, 'loudnessOffsetDb', {
    label: 'Loudness offset (dB)',
    min: -LOUDNESS_OFFSET_MAX_DB,
    max: LOUDNESS_OFFSET_MAX_DB,
    step: 1,
  });
  selectBinding(this.place('outputBuffer'), this.guiState, 'outputBuffer', 'Output buffer (next play)', {
    Standard: 'standard',
    Small: 'small',
  });
  selectBinding(
    this.place('outputLatencyCompensation'),
    this.guiState,
    'outputLatencyCompensation',
    'Latency compensation (next play)',
    { Off: 'off', Auto: 'auto' },
  );
  this.outputLatencyLiveController = this.place('outputLatencyLive').addBinding(this.outputLatencyLive, 'text', {
    label: 'Output latency (now)',
    readonly: true,
  });
  this.outputLatencyController = this.place('outputLatencyStatus').addBinding(this.outputLatencyStatus, 'text', {
    label: 'Output latency (last play)',
    readonly: true,
  });
  this.place('compressorEnabled')
    .addBinding(this.guiState, 'compressor', { label: 'Enabled' })
    .on('change', ({ value }) => {
      this.gameplayView?.setAudioCompressor(value);
      this.refreshCompressorStageVisibility();
    });
  selectBinding(this.place('compressorEngine'), this.guiState, 'compressorEngine', 'Engine', {
    'Low latency': 'low-latency',
    'Browser (look-ahead)': 'native',
  }).on('change', ({ value }) => this.gameplayView?.setAudioCompressorEngine(value));
  this.layout?.folder('compressorStages').element.setAttribute('data-hide-empty-options-folder', '');
  for (const [key, label, stage] of [
    ['compressorKey', 'Key', 'key'],
    ['compressorBGM', 'BGM', 'bgm'],
    ['compressorMaster', 'Master', 'master'],
  ] as const) {
    this.compressorStageControllers.push(
      this.place(key)
        .addBinding(this.guiState, key, { label })
        .on('change', ({ value }) => this.gameplayView?.setAudioCompressorStageEnabled(stage, value)),
    );
  }
  this.buildCompressorTuningGUI(this.place('compressorTuning'));
}

/** The loudness offset applies only with loudness normalization on, so it shows only then. */
export function refreshLoudnessOffsetVisibility(this: OptionsDialog): void {
  if (this.loudnessOffsetController !== undefined)
    this.loudnessOffsetController.hidden = !this.guiState.loudnessNormalization;
}
