import { cloudflareAccountId, serviceHosts, userContentHost } from './env.ts';
import {
  PREVIEW_ACCESS_APP_NAME,
  PREVIEW_ACCESS_POLICY_NAME,
  PREVIEW_CONTENT_ACCESS_APP_NAME,
  PREVIEW_CONTENT_ACCESS_POLICY_NAME,
  previewAccessApplication,
  previewAccessGroupId,
  previewAccessPolicy,
  previewIdentityProviderIds,
  previewContentAccessApplication,
  previewContentAccessHost,
  previewContentAccessPolicy,
  PREVIEW_REGISTRY_ACCESS_APP_NAME,
  previewRegistryAccessApplication,
  PREVIEW_SCOREBOARD_ACCESS_APP_NAME,
  previewScoreboardAccessApplication,
  PREVIEW_PLAY_EMBED_ACCESS_APP_NAME,
  previewPlayEmbedAccessApplication,
} from './access.ts';

/**
 * `node scripts/cloudflare/access-apply.ts [--apply]` puts the preview hosts behind Cloudflare Access (access.ts), and
 * opens to anyone the preview's user content host (`USER_CONTENT_DOMAIN`, when it is a subdomain of the site), the
 * paths of the preview Registry that Be-Music Play, Bemuse and beatoraja read, the Scoreboard summary the Dashboard
 * reads and the paths of the Player's embed that a Registry track page frames.
 * Without `--apply` it only prints what it would send. Running it again updates the same policy and application.
 *
 * Needs `CLOUDFLARE_ACCOUNT_ID`, `SITE_DOMAIN` and `CLOUDFLARE_API_TOKEN` (Access: Apps and Policies Edit, and Access:
 * Organizations, Identity Providers, and Groups Read), from the environment or `.env.cloudflare`. The GitHub and
 * One-time PIN login methods and the rule group of the allowed people (`PREVIEW_ACCESS_GROUP_NAME`) must already exist
 * in Zero Trust; this script never changes who is in the group.
 */
const apply = process.argv.includes('--apply');
const accountId = cloudflareAccountId();
const { customDomains, hosts } = serviceHosts(true);
// Access protects the preview's custom domains; on workers.dev each Worker turns on Access in its own settings instead.
if (!customDomains) throw new Error('Cloudflare Access here covers a custom domain: set SITE_DOMAIN.');
const previewSite = hosts.dashboard;
const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
if (!accountId || !token) throw new Error('Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.');
const base = `https://api.cloudflare.com/client/v4/accounts/${accountId}/access`;

interface Named {
  id: string;
  name: string;
  type?: string;
}

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await response.json()) as { success: boolean; errors?: unknown; result: T };
  if (!response.ok || !json.success) {
    throw new Error(`${method} ${path} failed (${response.status}): ${JSON.stringify(json.errors)}`);
  }
  return json.result;
}

/** Create `body` at `path`, or replace the existing entry with the same name. */
async function upsert(path: string, existing: Named | undefined, body: { name: string }): Promise<string> {
  const action = existing ? `update ${path}/${existing.id}` : `create ${path}`;
  console.log(`${apply ? '' : '[dry run] '}${action}: ${body.name}`);
  if (!apply) {
    console.log(JSON.stringify(body, null, 2));
    return existing?.id ?? '<new id>';
  }
  const result = existing
    ? await api<Named>('PUT', `${path}/${existing.id}`, body)
    : await api<Named>('POST', path, body);
  return result.id;
}

const providers = await api<Named[]>('GET', '/identity_providers');
const providerIds = previewIdentityProviderIds(providers);
const groupId = previewAccessGroupId(await api<Named[]>('GET', '/groups'));

const policies = await api<Named[]>('GET', '/policies');
const policyId = await upsert(
  '/policies',
  policies.find((policy) => policy.name === PREVIEW_ACCESS_POLICY_NAME),
  previewAccessPolicy(groupId),
);

const apps = await api<Named[]>('GET', '/apps');
await upsert(
  '/apps',
  apps.find((app) => app.name === PREVIEW_ACCESS_APP_NAME),
  previewAccessApplication(previewSite, policyId, providerIds),
);

// Four parts of the preview stay public, each a more specific application with the same bypass policy: the user
// content host, the paths of the Registry that players read, the Scoreboard summary the Dashboard reads from its own
// origin, and the Player's embed that a Registry track page frames.
const contentHost = previewContentAccessHost(previewSite, userContentHost(true));
const bypassPolicyId = await upsert(
  '/policies',
  policies.find((policy) => policy.name === PREVIEW_CONTENT_ACCESS_POLICY_NAME),
  previewContentAccessPolicy(),
);
if (contentHost !== undefined) {
  await upsert(
    '/apps',
    apps.find((app) => app.name === PREVIEW_CONTENT_ACCESS_APP_NAME),
    previewContentAccessApplication(contentHost, bypassPolicyId),
  );
}
await upsert(
  '/apps',
  apps.find((app) => app.name === PREVIEW_REGISTRY_ACCESS_APP_NAME),
  previewRegistryAccessApplication(hosts.registry, bypassPolicyId),
);
await upsert(
  '/apps',
  apps.find((app) => app.name === PREVIEW_SCOREBOARD_ACCESS_APP_NAME),
  previewScoreboardAccessApplication(hosts.scoreboard, bypassPolicyId),
);
await upsert(
  '/apps',
  apps.find((app) => app.name === PREVIEW_PLAY_EMBED_ACCESS_APP_NAME),
  previewPlayEmbedAccessApplication(hosts.play, bypassPolicyId),
);
if (!apply) console.log('Nothing was changed. Run again with --apply to send it.');
