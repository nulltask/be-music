/**
 * Which notes stay on the lane grid's judge line once their beat has passed. The choice of rules is the browser
 * player's (docs/player-browser.md#note-visibility): LR2's for a chart without `#SCROLL` / `#SPEED`, beatoraja's for one
 * with either.
 */

/** The parts of a drawn note the rules read. */
export interface TUIHeldNote {
  beat: number;
  endBeat?: number;
  judged: boolean;
  mine?: boolean;
  invisible?: boolean;
  /** An object of the FREE ZONE channels, drawn as a zone and never judged. */
  freeZone?: true;
  /** A FREE ZONE judged as one note, which draws as a zone too. */
  judgedZone?: true;
  /** A note of a `#CONDITIONAL` branch the play is not taking. */
  conditionalHidden?: true;
}

/** Whether a chart scrolls by LR2's rules: no `#SCROLL` / `#SPEED` point other than 1, which LR2 does not play. */
export function followsLR2NoteDrawing(
  scroll: ReadonlyArray<{ readonly speed: number }> | undefined,
  speed: ReadonlyArray<{ readonly speed: number }> | undefined,
): boolean {
  return [scroll, speed].every((timeline) => timeline?.every((point) => point.speed === 1) ?? true);
}

/**
 * Whether a note waits on the judge line under LR2's rules, however far its beat has passed: until it is judged, a miss
 * included. A mine, an invisible note and a FREE ZONE go once passed, as in the browser player.
 */
export function waitsForJudgment(note: TUIHeldNote): boolean {
  return (
    !note.judged &&
    note.mine !== true &&
    note.invisible !== true &&
    note.conditionalHidden !== true &&
    note.freeZone !== true &&
    note.judgedZone !== true
  );
}
