// What the services keep of the Scoreboard's answers. Three things make such an answer wrong at once: another player
// signs in, a play of the player's arrives there, and the judge ruleset changes. Every service that keeps answers is a
// `ScoreboardCache`, which joins the app's one `ScoreboardCaches` as it is made, so none of them misses one of the three.

/** The app's caches of the Scoreboard's answers, told together. */
export class ScoreboardCaches {
  private readonly all: ScoreboardCache[] = [];

  /** Called by {@link ScoreboardCache} itself. */
  public join(cache: ScoreboardCache): void {
    this.all.push(cache);
  }

  /** The Scoreboard answered, and says who is signed in, a guest too, by handle; `undefined` when nobody is. */
  public setPlayer(handle: string | undefined): void {
    for (const cache of this.all) cache.setPlayer(handle);
  }

  /** A play of the player's reached the Scoreboard. */
  public submitted(): void {
    for (const cache of this.all) cache.submitted();
  }

  /** The judge ruleset changed: the answers are of its records. */
  public rulesetChanged(): void {
    for (const cache of this.all) cache.rulesetChanged();
  }
}

/**
 * A service that keeps answers of the Scoreboard. What it reads across one of these calls was asked for before it, so it
 * is not kept as fresh.
 */
export abstract class ScoreboardCache {
  protected constructor(caches: ScoreboardCaches) {
    caches.join(this);
  }

  /** Who is signed in, by handle; another player's answers are forgotten. Repeated with the same handle at each read. */
  public abstract setPlayer(handle: string | undefined): void;
  /** What was answered before is asked for again when it is next needed. What shows stays until then. */
  public abstract submitted(): void;
  public abstract rulesetChanged(): void;
}
