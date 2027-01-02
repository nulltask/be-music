import type {
  ChartHash,
  RegistryChartEntry,
  RegistryChartPictures,
  RegistryChartStatsPage,
  RegistryChartTrack,
  RegistryCourseLink,
  RegistryLibraryAPI,
  RegistryPublishedTable,
} from '@be-music/registry-schema';
import { WorkerEntrypoint } from 'cloudflare:workers';
import { createApp } from '../app.ts';
import { chartFiles } from '../courses/resolve.ts';
import type { Env } from '../env.ts';
import { catalogStatsPage } from './chart-stats.ts';
import {
  chartEntries,
  chartPictures,
  chartTracks,
  coursesByFingerprint,
  publishedTables,
  TABLE_FILE_PATH,
} from './scoreboard-reads.ts';
import { libraryReasons, type LibraryReason } from './contains.ts';
import { run, target, type LibraryResult } from './rpc.ts';
import {
  listSubscriptions,
  subscriptionRevision,
  subscribe,
  unsubscribe,
  type LibraryContext,
  type SubscriptionView,
} from './subscriptions.ts';

let app: ReturnType<typeof createApp> | undefined;

/**
 * What the Scoreboard asks the Registry over a service binding (ADR 0055). The subscription operations serve the
 * player's `/api/*` on the player's origin (docs/registry-spec.md section 3.5): the Scoreboard calls them with the
 * Account its session holds, and vouches for `accountSub` (an Accounts `sub` of a non-guest Account). The reads answer
 * only what the Registry's public pages and lookups already show: where a chart or a Course is published, which chart a
 * file hash names, the chart statistics of a catalog, and the difficulty tables it publishes. No public route reaches this entrypoint; only a bound Worker
 * can.
 */
export class RegistryLibrary extends WorkerEntrypoint<Env> implements RegistryLibraryAPI {
  private context(): LibraryContext {
    const origin = this.env.PUBLIC_ORIGIN ?? 'http://localhost';
    return { env: this.env, now: Date.now, origin: new URL(origin).origin };
  }

  async chartStatsPage(
    kind: 'artist' | 'team' | 'track',
    id: string,
    page: number,
  ): Promise<RegistryChartStatsPage | null> {
    return catalogStatsPage(this.context(), kind, id, page);
  }

  async chartTracks(fingerprints: string[]): Promise<Record<string, RegistryChartTrack[]>> {
    return chartTracks(this.env, fingerprints);
  }

  async chartEntries(fingerprints: string[]): Promise<Record<string, RegistryChartEntry>> {
    return chartEntries(this.context(), fingerprints);
  }

  async chartPictures(fingerprint: string): Promise<RegistryChartPictures> {
    return chartPictures(this.env, fingerprint);
  }

  async chartFiles(hashes: ChartHash[]): Promise<Record<string, string[]>> {
    return chartFiles(this.env, hashes);
  }

  async coursesByFingerprint(courseFingerprint: string): Promise<RegistryCourseLink[]> {
    return coursesByFingerprint(this.env, courseFingerprint);
  }

  async publishedTables(): Promise<RegistryPublishedTable[]> {
    return publishedTables(this.env);
  }

  /**
   * A published table's page, header or data, as the public routes serve them, so the Scoreboard reads a table through
   * the binding while the preview's hosts are behind Cloudflare Access. Nothing else is served here.
   */
  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== 'GET' || !TABLE_FILE_PATH.test(url.pathname)) {
      return new Response('Not found', { status: 404 });
    }
    // On the Registry's own host, whichever origin the caller named: the routes answer by host.
    const own = new URL(url.pathname, this.env.PUBLIC_ORIGIN ?? url.origin);
    app ??= createApp();
    return app.fetch(
      new Request(own, { headers: { accept: request.headers.get('accept') ?? '*/*' } }),
      this.env,
      this.ctx,
    );
  }

  async subscriptions(accountSub: string): Promise<LibraryResult<SubscriptionView[]>> {
    return run(accountSub, () => listSubscriptions(this.context(), accountSub));
  }

  async subscriptionRevision(accountSub: string, type: string, id: string): Promise<LibraryResult<number>> {
    return run(accountSub, () => subscriptionRevision(this.context(), accountSub, ...target(type, id)));
  }

  async subscribe(
    accountSub: string,
    type: string,
    id: string,
    expected?: string,
  ): Promise<LibraryResult<{ subscription: SubscriptionView; created: boolean }>> {
    return run(accountSub, () => subscribe(this.context(), accountSub, ...target(type, id), expected));
  }

  async libraryReasons(accountSub: string, type: string, id: string): Promise<LibraryResult<LibraryReason[]>> {
    return run(accountSub, () => {
      const [kind, targetId] = target(type, id);
      return libraryReasons(this.context(), accountSub, { kind, id: targetId });
    });
  }

  async unsubscribe(accountSub: string, type: string, id: string, expected?: string): Promise<LibraryResult<null>> {
    return run(accountSub, async () => {
      await unsubscribe(this.context(), accountSub, ...target(type, id), expected);
      return null;
    });
  }
}
