import type { PlayerInputCommand } from '@be-music/player-engine/signals';
import { clampPlayTempo } from '../../runtime/play-tempo.ts';

type TempoCommandSink = { pushCommand: (command: PlayerInputCommand) => void };

/**
 * The tempo changes the host asks a play for, pushed to the engine as its `{ kind: 'tempo' }` input command. A change
 * asked for before the engine's input bus is up waits for it. With `enabled` false (keep pitch, or a replay) it takes
 * none. The tempo in force is what the engine reports (`PlaySession.tempo`), not what was asked for here.
 */
export class LiveTempo {
  private readonly enabled: boolean;
  private pending: number | undefined;
  private signals: TempoCommandSink | undefined;

  // A plain field, not a parameter property: Node's type stripping (which `pnpm bench` runs on) rejects those.
  public constructor(enabled = true) {
    this.enabled = enabled;
  }

  /** Asks the engine for `tempo` (clamped by `clampPlayTempo`). Returns whether the change was taken. */
  public request(tempo: number): boolean {
    if (!this.enabled) return false;
    const next = clampPlayTempo(tempo);
    if (this.signals === undefined) this.pending = next;
    else this.signals.pushCommand({ kind: 'tempo', tempo: next });
    return true;
  }

  /** The engine's input bus is up (or gone, `undefined`): a change asked for before goes out now. */
  public attach(signals: TempoCommandSink | undefined): void {
    this.signals = signals;
    if (signals === undefined || this.pending === undefined) return;
    signals.pushCommand({ kind: 'tempo', tempo: this.pending });
    this.pending = undefined;
  }
}
