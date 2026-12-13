import { catalogStatsPage } from './chart-stats.ts';
import { WorkerEntrypoint } from 'cloudflare:workers';
import type { Env } from '../env.ts';
import { run, target, type LibraryResult } from './rpc.ts';
import {
  listSubscriptions,
  subscribe,
  unsubscribe,
  type LibraryContext,
  type SubscriptionView,
} from './subscriptions.ts';

/**
 * The subscription operations for the Workers that sign players in (docs/registry-spec.md section 3.5): the Scoreboard
 * serves the player's `/api/*` on the player's origin, so it calls these through a service binding with the Account
 * its session holds. No public route reaches this entrypoint; only a bound Worker can, and it vouches for `accountSub`
 * (an Accounts `sub` of a non-guest Account).
 */
export class RegistryLibrary extends WorkerEntrypoint<Env> {
  private context(): LibraryContext {
    const origin = this.env.PUBLIC_ORIGIN ?? 'http://localhost';
    return { env: this.env, now: Date.now, origin: new URL(origin).origin };
  }

  async chartStatsPage(kind: 'artist' | 'team' | 'track', id: string, page: number) {
    return catalogStatsPage(this.context(), kind, id, page);
  }

  async subscriptions(accountSub: string): Promise<LibraryResult<SubscriptionView[]>> {
    return run(accountSub, () => listSubscriptions(this.context(), accountSub));
  }

  async subscribe(
    accountSub: string,
    type: string,
    id: string,
  ): Promise<LibraryResult<{ subscription: SubscriptionView; created: boolean }>> {
    return run(accountSub, () => subscribe(this.context(), accountSub, ...target(type, id)));
  }

  async unsubscribe(accountSub: string, type: string, id: string): Promise<LibraryResult<null>> {
    return run(accountSub, async () => {
      await unsubscribe(this.context(), accountSub, ...target(type, id));
      return null;
    });
  }
}
