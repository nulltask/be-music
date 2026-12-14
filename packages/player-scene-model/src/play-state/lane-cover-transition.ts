import { easeHiSpeed } from '../play-options/hi-speed.ts';
import type { LaneCoverState } from './lane-cover.ts';
import type { PlaySide } from './types.ts';

/** How long the drawn covers slide to a new setting: quick enough to follow the cover keys held down. */
export const LANE_COVER_TRANSITION_MS = 100;

/** How much of the lane each cover of a side shows: 0 for one switched off. */
interface ShownHeights {
  readonly side: PlaySide;
  readonly sudden: number;
  readonly hidden: number;
  readonly lift: number;
}

function shownHeights(cover: LaneCoverState): ShownHeights {
  return {
    side: cover.side,
    sudden: cover.suddenOn ? cover.sudden : 0,
    hidden: cover.hiddenOn ? cover.hidden : 0,
    lift: cover.liftOn === false ? 0 : cover.lift,
  };
}

/**
 * The lane covers as drawn, sliding to each new setting instead of jumping: a step of the cover keys, a switch or a
 * replay's recorded change moves each SUDDEN+, HIDDEN+ and LIFT over {@link LANE_COVER_TRANSITION_MS} with the hi-speed
 * scroll's ease, from wherever it is (mid-slide included). A cover switched on rises from 0 and one switched off falls
 * to 0. Visual only: the play state, the judgment and the replay keep the setting itself. Time comes in as `nowMs`.
 */
export class LaneCoverTransition {
  private target: readonly LaneCoverState[] | undefined;
  private from: readonly ShownHeights[] = [];
  private startMs = 0;
  private readonly durationMs: number;

  public constructor(durationMs: number = LANE_COVER_TRANSITION_MS) {
    this.durationMs = durationMs;
  }

  /**
   * The covers to draw at `nowMs` for the setting `covers`. Returns `covers` itself once the slide is over (and for the
   * first setting, or one with other sides, which it takes at once).
   */
  public update(covers: readonly LaneCoverState[], nowMs: number): readonly LaneCoverState[] {
    const previous = this.target;
    if (covers !== previous) {
      const sameSides =
        previous !== undefined &&
        previous.length === covers.length &&
        previous.every((cover, index) => cover.side === covers[index]!.side);
      if (!sameSides) {
        this.jump(covers);
        return covers;
      }
      this.from = this.heightsAt(previous, nowMs);
      this.target = covers;
      this.startMs = nowMs;
    }
    if (!(this.durationMs > 0) || nowMs >= this.startMs + this.durationMs) return covers;
    return this.drawnAt(covers, nowMs);
  }

  /** Takes `covers` at once, with no slide: a play starting, or a view that was not drawing. */
  public jump(covers: readonly LaneCoverState[]): void {
    this.target = covers;
    this.from = covers.map(shownHeights);
    this.startMs = Number.NEGATIVE_INFINITY;
  }

  private heightsAt(covers: readonly LaneCoverState[], nowMs: number): ShownHeights[] {
    return this.drawnAt(covers, nowMs).map(shownHeights);
  }

  private drawnAt(covers: readonly LaneCoverState[], nowMs: number): LaneCoverState[] {
    return covers.map((cover, index) => {
      const from = this.from[index] ?? shownHeights(cover);
      const to = shownHeights(cover);
      const ease = (part: 'sudden' | 'hidden' | 'lift') =>
        easeHiSpeed(from[part], to[part], this.startMs, nowMs, this.durationMs);
      const sudden = ease('sudden');
      const hidden = ease('hidden');
      const lift = ease('lift');
      return {
        ...cover,
        sudden,
        suddenOn: sudden > 0,
        hidden,
        hiddenOn: hidden > 0,
        lift,
        liftOn: lift > 0,
      };
    });
  }
}
