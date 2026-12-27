// Work whose result only the newest request may install, such as a skin loaded for the options just picked. Loads do not
// finish in the order they were asked for, so each one checks that it is still the newest after every wait.
//
// A screen on its way to the stage has a navigation for this (`app/scene-router.ts`).

/** One request of a {@link Latest}. */
export interface LatestRequest {
  /** Whether nothing has been requested since. */
  readonly current: boolean;
}

/** The requests for one thing: a newer one makes those before it stale. */
export class Latest {
  private newest = 0;

  /** Begins a request. Call it before the first `await`, and install the result only while the request is `current`. */
  public begin(): LatestRequest {
    this.newest += 1;
    const request = this.newest;
    const isCurrent = () => request === this.newest;
    return {
      get current() {
        return isCurrent();
      },
    };
  }
}
