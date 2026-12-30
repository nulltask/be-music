import { Latest, type LatestRequest } from '../../latest.ts';

// Which theme of a skin family is mounted. A theme takes a moment to load, and one that is dropped waits for the player
// to confirm it, so the themes asked for do not become ready in the order they were asked for: the one picked last is
// the one that stays (`Latest`).

/** The themes of one family asked for, and the one dropped that waits to be confirmed. */
export class ThemeRequests<Theme> {
  private readonly picks = new Latest();
  private readonly drops = new Latest();
  private waiting: Theme | undefined;

  public get hasWaiting(): boolean {
    return this.waiting !== undefined;
  }

  /** A theme to mount once it is ready. It replaces every theme picked or dropped before it. */
  public pick(): LatestRequest {
    this.drops.begin();
    this.waiting = undefined;
    return this.picks.begin();
  }

  /** A dropped theme, which {@link wait}s once loaded. It replaces the one dropped before it, and no theme picked. */
  public drop(): LatestRequest {
    return this.drops.begin();
  }

  public wait(theme: Theme): void {
    this.waiting = theme;
  }

  /** The player confirmed the drop: the theme that waits, picked now. */
  public take(): { readonly theme: Theme; readonly request: LatestRequest } | undefined {
    const theme = this.waiting;
    return theme === undefined ? undefined : { theme, request: this.pick() };
  }
}
