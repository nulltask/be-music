/**
 * The moments of a play a view animates against, in the view contract's words (`PlayViewEvent`, `view/types.ts`): what
 * the play session raises for its view (`PlayMoment`: the scene stages, the exit phases, judgments, the full combo,
 * gauge moves, bombs, the engine's lane commands and the view settings the player's keys change), handed to the view in
 * each `PlayFrame`.
 */

import { isJudgmentKind } from '@be-music/player-scene-model';
import { findLastIndexAtOrBefore } from '@be-music/shared-utils/core';
import type { PlayViewEvent } from '../../view/types.ts';
import type { PlayMoment } from './play-session-theme.ts';

/**
 * `event` as a view reads it, or `undefined` for a judgment the view has no word for (the engine's READY). A judge
 * moment carries its judgment, lane, timing and combo; a lane command maps to a lane, hold, long-note or POOR-image
 * event.
 */
export function playViewEventFromMoment(event: PlayMoment): PlayViewEvent | undefined {
  switch (event.kind) {
    case 'scene-start':
    case 'input-start':
    case 'load-end':
    case 'play-start':
    case 'music-end':
    case 'exit-fade-out':
    case 'exit-close':
      return { kind: event.kind, atMs: event.at };
    case 'judge':
      if (!isJudgmentKind(event.judge)) return undefined;
      return {
        kind: 'judge',
        judge: event.judge,
        side: event.side,
        ...(event.channel !== undefined ? { channel: event.channel } : {}),
        ...(event.deltaMs !== undefined ? { deltaMs: event.deltaMs } : {}),
        ...(event.emptyPoor === true ? { emptyPoor: true } : {}),
        ...(event.emptyPoorDeltaMs !== undefined ? { emptyPoorDeltaMs: event.emptyPoorDeltaMs } : {}),
        combo: event.combo,
        ...(event.courseCombo !== undefined ? { courseCombo: event.courseCombo } : {}),
        atMs: event.at,
      };
    case 'full-combo':
      return { kind: 'full-combo', atMs: event.at };
    case 'gauge':
      return { kind: 'gauge', previous: event.previous, next: event.next, atMs: event.at };
    case 'bomb':
      return { kind: 'bomb', channel: event.channel, atMs: event.at };
    case 'view-setting':
      return { kind: 'view-setting', setting: event.setting, atMs: event.at };
    case 'seek':
      return { kind: 'seek', seconds: event.seconds, gauge: event.gauge, judgments: event.judgments, atMs: event.at };
    case 'lane-command': {
      const { command, at: atMs } = event;
      switch (command.kind) {
        case 'flash-lane':
          return { kind: 'lane', channel: command.channel, action: 'flash', atMs };
        case 'press-lane':
          return { kind: 'lane', channel: command.channel, action: 'press', atMs };
        case 'release-lane':
          return { kind: 'lane', channel: command.channel, action: 'release', atMs };
        case 'hold-lane-until-beat':
          return { kind: 'lane-hold', channel: command.channel, untilBeat: command.beat, atMs };
        case 'long-note-start':
          return { kind: 'long-note-start', channel: command.channel, beat: command.beat, mode: command.mode, atMs };
        case 'long-note-end':
          return { kind: 'long-note-end', channel: command.channel, outcome: command.outcome, atMs };
        case 'hell-charge':
          return { kind: 'hell-charge', channel: command.channel, beat: command.beat, state: command.state, atMs };
        case 'trigger-poor-bga':
          return { kind: 'poor-bga', shown: true, seconds: command.seconds, atMs };
        case 'clear-poor-bga':
          return { kind: 'poor-bga', shown: false, atMs };
        case 'judge-timing':
        case 'note-passed':
        case 'scratch-spin':
        case 'seek':
          return undefined;
      }
    }
  }
}

/**
 * Whether what each event stands for outlives a seek. The scene's stages do; what a view started for the judgments and
 * the lanes before is void (the `seek` event), so those events are too.
 */
const OUTLIVES_SEEK = {
  'scene-start': true,
  'input-start': true,
  'load-end': true,
  'play-start': true,
  'music-end': true,
  'exit-fade-out': true,
  'exit-close': true,
  judge: false,
  'full-combo': false,
  gauge: false,
  bomb: false,
  'bomb-retired': false,
  lane: false,
  'lane-hold': false,
  'long-note-start': false,
  'long-note-end': false,
  'hell-charge': false,
  'poor-bga': false,
  'view-setting': false,
  seek: false,
} satisfies Record<PlayViewEvent['kind'], boolean>;

/**
 * The view events of a play so far, for the views that draw it: each view gets every event once, in order, so one that
 * takes over halfway has what the one before it had. A seek (a PRACTICE loop's too) drops what it makes void.
 */
export class PlayViewHistory {
  private events: { readonly order: number; readonly event: PlayViewEvent }[] = [];
  private added = 0;
  /** The order of the last event each view got. */
  private readonly given = new WeakMap<object, number>();

  public add(event: PlayViewEvent): void {
    if (event.kind === 'seek') this.events = this.events.filter((past) => OUTLIVES_SEEK[past.event.kind]);
    this.added += 1;
    this.events.push({ order: this.added, event });
  }

  /** The events `view` has not had yet, oldest first; it has them now. */
  public take(view: object): PlayViewEvent[] {
    const last = findLastIndexAtOrBefore(this.events, this.given.get(view) ?? 0, ({ order }) => order);
    this.given.set(view, this.added);
    return this.events.slice(last + 1).map(({ event }) => event);
  }
}
