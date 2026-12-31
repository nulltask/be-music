// The plays on their way to the Scoreboard. Each is written down before it is sent and struck off once the Scoreboard
// has answered for it, so a play made offline, or cut off by a closed tab, is sent later instead of never. One whose
// answer was lost is sent again: the Scoreboard knows a play it already has (docs/scoreboard.md section 5.2). The best
// EX-SCOREs it has taken stay on record here, for the "Submit when" rule (`scoreboard-submit-rule.ts`).

import {
  submitCourseToScoreboard,
  submitToScoreboard,
  type CourseScoreboardSubmission,
  type CourseScoreboardSubmitResult,
  type ScoreboardClientOptions,
  type ScoreboardSubmission,
  type ScoreboardSubmitResult,
} from './scoreboard.ts';
import type { PlayStanding } from './scoreboard-submit-rule.ts';
import { UNVERIFIED_OWNER } from './services/library-owner.ts';
import { readRenewedSession, renewSession } from './session-renewal.ts';

interface Submissions {
  play: ScoreboardSubmission;
  course: CourseScoreboardSubmission;
}
interface Results {
  play: ScoreboardSubmitResult;
  course: CourseScoreboardSubmitResult;
}
/** What can be sent: a play, or a course run. */
export type OutboxKind = keyof Submissions;

/** How each kind is sent. */
const SENDERS: {
  readonly [K in OutboxKind]: (submission: Submissions[K], options: ScoreboardClientOptions) => Promise<Results[K]>;
} = { play: submitToScoreboard, course: submitCourseToScoreboard };

/** A kept play, as it is stored. */
export interface OutboxEntry<K extends OutboxKind = OutboxKind> {
  readonly version: 0;
  readonly kind: K;
  readonly submission: Submissions[K];
  /**
   * Whose play it is (`currentLibraryOwner`), and so the only account it is sent to. A guest's become the account's that
   * Accounts merges the guest into (`services/linked-guests.ts`). A page opened offline cannot tell
   * (`UNVERIFIED_OWNER`): its plays go to the account signed in once the player is online.
   */
  readonly owner: string;
  /** What the play is compared with; none for a course run, which is always sent. */
  readonly standing?: PlayStanding;
}

/** The plays of one player that one best is kept of: the owner, and a {@link PlayStanding} without its EX-SCORE. */
export type OutboxPlace = readonly [
  owner: string,
  ruleset: PlayStanding['ruleset'],
  board: PlayStanding['board'],
  chartFingerprint: string,
];

function placeOf(owner: string, { ruleset, board, chartFingerprint }: PlayStanding): OutboxPlace {
  return [owner, ruleset, board, chartFingerprint];
}

/** Where the kept plays are (`scoreboard-outbox-database.ts`). */
export interface OutboxStore {
  /** The ids of the kept plays, in their order: the oldest first. */
  ids(): Promise<string[]>;
  read(id: string): Promise<unknown>;
  write(id: string, entry: OutboxEntry): Promise<void>;
  remove(id: string): Promise<void>;
  /** The kept plays of `place`. */
  waitingAt(place: OutboxPlace): Promise<unknown[]>;
  /** The best EX-SCORE the Scoreboard has taken at `place`, if any. */
  best(place: OutboxPlace): Promise<unknown>;
  /** Makes `exScore` the best at `place`, unless a better one is there. */
  raiseBest(place: OutboxPlace, exScore: number): Promise<void>;
}

/** What became of a play that was sent. */
export interface Delivery<K extends OutboxKind = OutboxKind> {
  /** The Scoreboard's answer; none when it could not be reached. */
  readonly result?: Results[K];
  /** Why it could not be reached. */
  readonly error?: unknown;
  /** The play is kept here, and is sent later. */
  readonly kept: boolean;
}

export interface ScoreboardOutboxOptions {
  readonly store: OutboxStore;
  /** Whose page this is (`currentLibraryOwner`). */
  readonly owner: () => string | undefined;
  /** Sent as `Be-Music-Client`. */
  readonly client: string;
  /** Whether kept plays may be sent now: not while a play runs, nor while the player has submitting turned off. */
  readonly maySendKept: () => boolean;
  /** Kept plays have been answered for: `sent` reached the Scoreboard, and it refused the others for good. */
  readonly settledKept: (sent: number, refused: readonly string[]) => void;
  readonly warn: (message: string, error: unknown) => void;
}

/** The wait before kept plays are tried again: the Scoreboard counts submissions by the minute. It doubles up to the second. */
const RETRY_MS = 60_000;
const LONGEST_RETRY_MS = 16 * RETRY_MS;

/** Whether the Scoreboard may take the same request later: the sender has to sign in, wait, or find it working. */
function mayPass(httpStatus: number): boolean {
  return httpStatus === 401 || httpStatus === 408 || httpStatus === 429 || httpStatus >= 500;
}

/** Whether a play of `owner` can be sent later. A signed-out player's cannot: it belongs to no account. */
function isKeptFor(owner: string | undefined): owner is string {
  return owner === UNVERIFIED_OWNER || owner?.startsWith('account-') === true;
}

/** Whether the Scoreboard put a play it took among those of `standing`: it may keep one out of the rankings itself. */
function isTakenAt({ board, ruleset }: PlayStanding, result: ScoreboardSubmitResult): boolean {
  if (result.status === 'failed') return false;
  if (board === 'unranked') return true;
  const truncated = result.results.some((entry) => entry.ruleset === ruleset && entry.outcome !== undefined);
  return result.unranked === undefined && !truncated;
}

/** A stored entry; `undefined` for one that is gone, or that another version of the player wrote. */
function readEntry(stored: unknown): OutboxEntry | undefined {
  const entry = stored as Partial<OutboxEntry> | undefined;
  const readable =
    entry?.version === 0 &&
    typeof entry.kind === 'string' &&
    entry.kind in SENDERS &&
    typeof entry.owner === 'string' &&
    typeof entry.submission === 'object';
  return readable ? (entry as OutboxEntry) : undefined;
}

export class ScoreboardOutbox {
  private readonly options: ScoreboardOutboxOptions;
  /** The plays this page is sending. */
  private readonly sending = new Set<string>();
  private flushing = false;
  private wanted = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private retryMs = RETRY_MS;

  public constructor(options: ScoreboardOutboxOptions) {
    this.options = options;
  }

  /**
   * The best EX-SCORE of the player's plays of the same standing that the Scoreboard has taken or that wait here to be
   * sent. `undefined` when none is known, which does not say that it has none. Never rejects.
   */
  public async best(standing: PlayStanding): Promise<number | undefined> {
    const owner = this.options.owner();
    if (!isKeptFor(owner)) return undefined;
    const place = placeOf(owner, standing);
    const { store } = this.options;
    const known = await Promise.all([store.best(place), store.waitingAt(place)]).catch(() => undefined);
    if (known === undefined) return undefined;
    const [taken, waiting] = known;
    const exScores = [taken, ...waiting.map((stored) => readEntry(stored)?.standing?.exScore)].filter(
      (exScore) => typeof exScore === 'number',
    );
    return exScores.length === 0 ? undefined : Math.max(...exScores);
  }

  /** Sends a play now, and keeps it until the Scoreboard has answered for it. Never rejects. */
  public async send<K extends OutboxKind>(
    kind: K,
    submission: Submissions[K],
    standing?: PlayStanding,
  ): Promise<Delivery<K>> {
    const owner = this.options.owner();
    if (!isKeptFor(owner)) return { ...(await this.deliver(kind, submission, undefined)), kept: false };
    // Ids sort by the time of the play.
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const delivery = await this.alone(id, async () => {
      // Sending does not wait for the store, nor depend on it.
      const entry = { version: 0, kind, submission, owner, ...(standing === undefined ? {} : { standing }) } as const;
      const written = this.options.store.write(id, entry).then(
        () => true,
        (error: unknown) => {
          this.options.warn('a play could not be kept until the Scoreboard has it', error);
          return false;
        },
      );
      const sent = await this.deliver(kind, submission, owner);
      const kept = await written;
      await this.noteTaken(owner, standing, sent);
      if (kept && !sent.kept) await this.strikeOff(id);
      return { ...sent, kept: sent.kept && kept };
    });
    if (delivery!.kept) this.retryLater();
    return delivery!;
  }

  /** Sends the kept plays that belong to whoever is signed in. Asked again meanwhile, it goes through them once more. */
  public async flush(): Promise<void> {
    this.wanted = true;
    if (this.flushing) return;
    this.flushing = true;
    try {
      while (this.wanted) {
        this.wanted = false;
        await this.sendKept();
      }
    } finally {
      this.flushing = false;
    }
  }

  private async sendKept(): Promise<void> {
    if (!this.options.maySendKept()) return;
    clearTimeout(this.timer);
    // Without a store nothing was kept.
    const ids = await this.options.store.ids().catch(() => []);
    if (ids.length === 0) return;
    const session = await readRenewedSession(fetch.bind(globalThis), renewSession).catch(() => undefined);
    if (session?.answered !== true) return this.retryLater();
    if (!session.signedIn) return;
    let sent = 0;
    const refused: string[] = [];
    let left = false;
    for (const id of ids) {
      if (!this.options.maySendKept()) break;
      const delivery = await this.alone(id, async () => {
        const entry = readEntry(await this.options.store.read(id).catch(() => undefined));
        // Gone: another tab has sent it.
        if (entry === undefined || (entry.owner !== session.owner && entry.owner !== UNVERIFIED_OWNER))
          return undefined;
        const answer = await this.deliver(entry.kind, entry.submission, entry.owner);
        await this.noteTaken(session.owner, entry.standing, answer);
        if (!answer.kept) await this.strikeOff(id);
        return answer;
      });
      if (delivery === undefined) continue;
      if (delivery.kept) {
        left = true;
        // Too many at once: the others would be refused as well. After any other failure they may still go through.
        if (delivery.result?.status === 'failed' && delivery.result.httpStatus === 429) break;
      } else if (delivery.result?.status === 'failed') {
        refused.push(delivery.result.error);
      } else {
        sent++;
      }
    }
    if (sent > 0) this.retryMs = RETRY_MS;
    if (sent > 0 || refused.length > 0) this.options.settledKept(sent, refused);
    if (left) this.retryLater();
  }

  private async deliver<K extends OutboxKind>(
    kind: K,
    submission: Submissions[K],
    owner: string | undefined,
  ): Promise<Delivery<K>> {
    try {
      const result = await SENDERS[kind](submission, {
        client: this.options.client,
        ...(owner !== undefined && owner !== UNVERIFIED_OWNER ? { owner } : {}),
      });
      return { result, kept: result.status === 'failed' && mayPass(result.httpStatus) };
    } catch (error) {
      return { error, kept: true };
    }
  }

  /** Keeps the EX-SCORE of a play the Scoreboard took. One that is not kept only lets a lower play be sent. */
  private async noteTaken(
    owner: string | undefined,
    standing: PlayStanding | undefined,
    sent: Delivery,
  ): Promise<void> {
    // Whose play it was, a page that could not tell does not know.
    if (standing === undefined || owner === undefined || owner === UNVERIFIED_OWNER) return;
    if (sent.result === undefined || !isTakenAt(standing, sent.result as ScoreboardSubmitResult)) return;
    await this.options.store
      .raiseBest(placeOf(owner, standing), standing.exScore)
      .catch((error: unknown) => this.options.warn('what the Scoreboard has taken could not be kept', error));
  }

  /** A play that stays stored by mistake is only sent once more. */
  private strikeOff(id: string): Promise<void> {
    return this.options.store
      .remove(id)
      .catch((error: unknown) => this.options.warn('a play the Scoreboard has is still kept here', error));
  }

  /** Runs `action` unless this page or another tab is sending the same play. */
  private async alone<T>(id: string, action: () => Promise<T>): Promise<T | undefined> {
    if (this.sending.has(id)) return undefined;
    this.sending.add(id);
    try {
      const locks = globalThis.navigator?.locks;
      if (typeof locks?.request !== 'function') return await action();
      return await locks.request(`be-music-scoreboard-outbox:${id}`, { ifAvailable: true }, async (lock) =>
        lock === null ? undefined : action(),
      );
    } finally {
      this.sending.delete(id);
    }
  }

  private retryLater(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, LONGEST_RETRY_MS);
  }
}
