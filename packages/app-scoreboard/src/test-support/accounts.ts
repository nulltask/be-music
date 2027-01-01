import { startTestAccounts as startAccounts } from '@be-music/service-auth-client/test-support';
import type { Env } from '../env.ts';

/** The Scoreboard's own host in these tests: a public one, where only a session of Accounts signs a player in. */
export const SERVICE_ORIGIN = 'https://scoreboard.example';

/** An Accounts service that signs players in to the Scoreboard of `env`. */
export const startTestAccounts = (env: Env) =>
  startAccounts(env, { origin: SERVICE_ORIGIN, clientId: 'scoreboard', audience: `${SERVICE_ORIGIN}/api` });
