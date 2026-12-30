import type { MessagePort } from 'node:worker_threads';
import type { LogEntry } from '@be-music/shared-utils/log';
import type { CreatePlayerUIRuntimeContext } from '@be-music/player-engine';
import type { PlayerJudgeComboSignalState, PlayerUICommand } from '@be-music/player-engine/signals';
import type { RulesetId } from '@be-music/player-engine/ruleset';
import type { PlayerUIFramePatch } from './ui-frame-patch.ts';

/**
 * What a play's screen is made from. The engine's context goes from the gameplay worker to the main thread and on to the
 * UI worker, without what cannot leave its thread: the signals, the abort signal and the callback. One type for the whole
 * way, so that a field the engine adds does not compile until each of them hands it on.
 */
export interface PlayUIInit extends Omit<
  CreatePlayerUIRuntimeContext,
  'stateSignals' | 'uiSignals' | 'loadSignal' | 'onBGALoadProgress'
> {
  judgeRuleset: RulesetId;
  kittyGraphics?: boolean;
  initialPaused: boolean;
  initialJudgeCombo: PlayerJudgeComboSignalState;
}

export interface NodeUIWorkerInitData extends PlayUIInit {
  useAlternateScreen?: boolean;
  stdinIsTTY: boolean;
  stdoutIsTTY: boolean;
}

export type NodeUIWorkerInboundMessage =
  | { kind: 'attach-bridge-port'; port: MessagePort }
  | { kind: 'abort'; reason?: string }
  | { kind: 'start' }
  | { kind: 'stop' }
  | { kind: 'dispose' }
  | { kind: 'frame'; frame: PlayerUIFramePatch }
  | { kind: 'commands'; commands: PlayerUICommand[] }
  | { kind: 'set-paused'; value: boolean }
  | { kind: 'set-high-speed'; value: number }
  | { kind: 'set-judge-combo'; state: PlayerJudgeComboSignalState }
  | { kind: 'trigger-poor'; seconds: number }
  | { kind: 'clear-poor' }
  | { kind: 'resize'; columns?: number; rows?: number };

export type NodeUIWorkerOutboundMessage =
  | { kind: 'ready'; bgaPlaybackEndSeconds?: number }
  | { kind: 'log'; entry: LogEntry }
  | { kind: 'unsupported' }
  | { kind: 'stopped' }
  | { kind: 'disposed' }
  | { kind: 'bga-load-progress'; progress: { ratio: number; detail?: string } }
  | { kind: 'error'; message: string };
