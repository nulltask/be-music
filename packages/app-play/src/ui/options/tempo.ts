import { selectBinding, type PaneBinding } from '../../pane-controls.ts';
// The Options dialog's Tempo folder. It is built with the dialog as `this` (`OptionsDialog`).
import { TEMPO_PERCENT_MAX, TEMPO_PERCENT_MIN, tempoFromPercent } from '../../play-tempo-settings.ts';
import type { OptionsDialog } from './index.ts';

const PITCH_MODES = {
  'Pitch follows tempo (LR2)': 'pitch',
  'Keep pitch': 'keep-pitch',
} as const;

/**
 * PRACTICE's own tempo, which the bar picker sets too (`practice-bars.ts`). It shows with PRACTICE off as well: a select
 * screen's PRACTICE button starts one without the switch, and the slider changes that play's tempo live.
 */
export function buildPracticeTempoRows(this: OptionsDialog): void {
  this.trackPlayOption(
    this.place('practiceTempoEnabled').addBinding(this.guiState, 'practiceTempoEnabled', {
      label: 'Change the practice tempo',
    }),
  );
  this.practiceTempoController = this.trackPlayOption(
    this.place('practiceTempoPercent')
      .addBinding(this.guiState, 'practiceTempoPercent', {
        label: 'Practice tempo (%)',
        min: TEMPO_PERCENT_MIN,
        max: TEMPO_PERCENT_MAX,
        step: 1,
      })
      .on('change', () => {
        if (this.playLock.liveTempoPlay !== 'practice') return;
        this.gameplayView?.setTempo(tempoFromPercent(this.guiState.practiceTempoPercent));
      }),
  );
  this.trackPlayOption(
    selectBinding(
      this.place('practiceTempoPitchMode'),
      this.guiState,
      'practiceTempoPitchMode',
      'Practice pitch',
      PITCH_MODES,
    ),
  );
}

/**
 * The play tempo (-50 % .. +50 %) and how a tempo change sounds, for the song tempo and NONSTOP FIT stages alike.
 */
export function buildTempoFolder(this: OptionsDialog): void {
  const trackPlayOption = (controller: PaneBinding): PaneBinding => this.trackPlayOption(controller);
  // The play tempo (-50 % .. +50 %) and how a tempo change sounds, for the song tempo and NONSTOP FIT stages alike.
  // Read when a play starts, so they are disabled during one; a play at another tempo is practice (not ranked, no
  // records).
  // With the pitch following the tempo, the slider stays enabled during a play and changes its tempo live.
  trackPlayOption(this.place('tempoEnabled').addBinding(this.guiState, 'tempoEnabled', { label: 'Enabled' }));
  this.tempoController = trackPlayOption(
    this.place('tempoPercent')
      .addBinding(this.guiState, 'tempoPercent', {
        label: 'Tempo (%)',
        min: TEMPO_PERCENT_MIN,
        max: TEMPO_PERCENT_MAX,
        step: 1,
      })
      .on('change', () => {
        if (this.playLock.liveTempoPlay !== 'play') return;
        const tempo = tempoFromPercent(this.guiState.tempoPercent);
        this.gameplayView?.setTempo(tempo);
      }),
  );
  trackPlayOption(selectBinding(this.place('tempoPitchMode'), this.guiState, 'tempoPitchMode', 'Pitch', PITCH_MODES));
  trackPlayOption(
    selectBinding(this.place('tempoStretchAlgorithm'), this.guiState, 'tempoStretchAlgorithm', 'Keep-pitch stretcher', {
      WSOLA: 'wsola',
      'Signalsmith Stretch': 'signalsmith',
    }),
  );
}
