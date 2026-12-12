/**
 * The Cloudflare Access application and policy that keep the preview environment (docs/services.md section 2) private.
 * `access-apply.ts` creates or updates them through the Cloudflare API; this module only builds the request bodies.
 *
 * Nothing here is a secret: Access does not depend on its configuration being hidden. The allowed email addresses
 * are personal data, though, so they come from `ACCESS_ALLOWED_EMAILS` (the environment or `.env.cloudflare`), never
 * from the repository.
 */

/**
 * Every preview host of `previewSite` (`preview.<SITE_DOMAIN>`): the Dashboard and Accounts on the apex, every other
 * service on a subdomain.
 */
export function previewAccessHosts(previewSite: string): [string, string] {
  return [previewSite, `*.${previewSite}`];
}

export const PREVIEW_ACCESS_APP_NAME = 'Be-Music preview';
export const PREVIEW_ACCESS_POLICY_NAME = 'Be-Music preview: allowed people';

/** Parse a comma- or whitespace-separated list of email addresses, lowercased and without duplicates. */
export function parseAllowedEmails(value: string | undefined): string[] {
  const emails = [
    ...new Set(
      (value ?? '')
        .split(/[\s,]+/)
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  for (const email of emails) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error(`Not an email address: ${email}`);
  }
  if (emails.length === 0) throw new Error('ACCESS_ALLOWED_EMAILS lists no email address.');
  return emails;
}

/** A reusable Access policy: allow the listed addresses, and only after they sign in with the given identity provider. */
export function previewAccessPolicy(emails: readonly string[], identityProviderId: string) {
  return {
    name: PREVIEW_ACCESS_POLICY_NAME,
    decision: 'allow',
    include: emails.map((email) => ({ email: { email } })),
    require: [{ login_method: { id: identityProviderId } }],
    exclude: [],
    session_duration: '24h',
  };
}

/** The self-hosted Access application covering every preview host, signing in only through the given provider. */
export function previewAccessApplication(previewSite: string, policyId: string, identityProviderId: string) {
  const hosts = previewAccessHosts(previewSite);
  return {
    type: 'self_hosted',
    name: PREVIEW_ACCESS_APP_NAME,
    domain: hosts[0],
    destinations: hosts.map((uri) => ({ type: 'public', uri })),
    allowed_idps: [identityProviderId],
    auto_redirect_to_identity: true,
    app_launcher_visible: false,
    session_duration: '24h',
    policies: [{ id: policyId, precedence: 1 }],
  };
}

export const PREVIEW_CONTENT_ACCESS_APP_NAME = 'Be-Music preview: user content';
export const PREVIEW_CONTENT_ACCESS_POLICY_NAME = 'Be-Music preview: public files';

/**
 * The preview's user content host when the preview application covers it: a subdomain of the site puts it one level
 * under `previewSite` (`usercontent.preview.<SITE_DOMAIN>`, docs/adr/0048-user-content-subdomain.md). A domain apart
 * from the site, or no content host, is outside Access and needs nothing.
 */
export function previewContentAccessHost(previewSite: string, contentHost: string | undefined): string | undefined {
  return contentHost !== undefined && contentHost.endsWith(`.${previewSite}`) ? contentHost : undefined;
}

/** A reusable Access policy that lets every request through without signing in. */
export function previewContentAccessPolicy() {
  return {
    name: PREVIEW_CONTENT_ACCESS_POLICY_NAME,
    decision: 'bypass',
    include: [{ everyone: {} }],
    require: [],
    exclude: [],
  };
}

/**
 * The Access application that opens the preview's user content host to anyone: players outside the browser (Bemuse,
 * beatoraja) read published files anonymously and cannot sign in to Access. The host serves only files of published
 * releases, whose publication state the Registry checks. Access applies the more specific application, so this one wins
 * over the wildcard of `previewAccessApplication` for this host alone.
 */
export function previewContentAccessApplication(contentHost: string, policyId: string) {
  return {
    type: 'self_hosted',
    name: PREVIEW_CONTENT_ACCESS_APP_NAME,
    domain: contentHost,
    destinations: [{ type: 'public', uri: contentHost }],
    app_launcher_visible: false,
    session_duration: '24h',
    policies: [{ id: policyId, precedence: 1 }],
  };
}

export const PREVIEW_REGISTRY_ACCESS_APP_NAME = 'Be-Music preview: Registry for the player';

/**
 * The paths of the preview Registry read without an Access session. The player reads the public API (`/v0/`) and the
 * files of a draft's preview link (`/preview/`) from its own origin, and a cross-origin `fetch` carries no session.
 * Bemuse reads the Bemuse catalogs (`/bemuse/`) the same way, and beatoraja the difficulty tables (`/tables/`)
 * outside a browser.
 */
export function previewRegistryAccessPaths(registryHost: string): [string, string, string, string] {
  return [`${registryHost}/v0/*`, `${registryHost}/preview/*`, `${registryHost}/bemuse/*`, `${registryHost}/tables/*`];
}

/**
 * The Access application that opens those paths to anyone, with the bypass policy of the user content host. The
 * Registry's other pages stay behind the preview application, and so does signing in to Accounts, so only the allowed
 * people hold a session or an access token. The API and the author pages of a table (`/tables/{id}/edit` and its forms)
 * authorize each request as they do in production, and a preview link is a signed token that expires.
 */
export function previewRegistryAccessApplication(registryHost: string, policyId: string) {
  const paths = previewRegistryAccessPaths(registryHost);
  return {
    type: 'self_hosted',
    name: PREVIEW_REGISTRY_ACCESS_APP_NAME,
    domain: paths[0],
    destinations: paths.map((uri) => ({ type: 'public', uri })),
    app_launcher_visible: false,
    session_duration: '24h',
    policies: [{ id: policyId, precedence: 1 }],
  };
}

export const PREVIEW_SCOREBOARD_ACCESS_APP_NAME = 'Be-Music preview: Scoreboard summary for the Dashboard';

/**
 * The path of the preview Scoreboard the Dashboard's page reads from its own origin: the signed-in account's summary
 * (`/api/v0/me/summary`). A cross-origin `fetch` carries no Access session, so Access would answer it with its sign-in
 * page and the Dashboard's Scoreboard card would say the Scoreboard did not answer.
 */
export function previewScoreboardAccessPath(scoreboardHost: string): string {
  return `${scoreboardHost}/api/v0/me/summary`;
}

/**
 * The Access application that opens that path to anyone, with the bypass policy of the user content host. The summary
 * answers only a Scoreboard session, which only the allowed people can get: the Scoreboard's pages and signing in to
 * Accounts stay behind the preview application.
 */
export function previewScoreboardAccessApplication(scoreboardHost: string, policyId: string) {
  const path = previewScoreboardAccessPath(scoreboardHost);
  return {
    type: 'self_hosted',
    name: PREVIEW_SCOREBOARD_ACCESS_APP_NAME,
    domain: path,
    destinations: [{ type: 'public', uri: path }],
    app_launcher_visible: false,
    session_duration: '24h',
    policies: [{ id: policyId, precedence: 1 }],
  };
}

export const PREVIEW_PLAY_EMBED_ACCESS_APP_NAME = 'Be-Music preview: Play embed for other pages';

/**
 * The paths of the preview Player that its embed (`/embed/`) loads inside another page's iframe: the embed page, the
 * built scripts, styles and workers (`/assets/`), the ffmpeg.wasm core a BGA video may need (`/ffmpeg-core/`) and the
 * icon. An iframe on another site carries no Access session, so Access would answer with its sign-in page, which
 * refuses to be framed. The player's own page (`/`) and the routes that sign in or call the Scoreboard are left out.
 */
export function previewPlayEmbedAccessPaths(playHost: string): [string, string, string, string] {
  return [`${playHost}/embed/*`, `${playHost}/assets/*`, `${playHost}/ffmpeg-core/*`, `${playHost}/favicon.svg`];
}

/**
 * The Access application that opens those paths to anyone, with the bypass policy of the user content host, so a
 * Registry track page previews its release in the embed. The files are the player's public build, and the embed
 * signs no one in, records nothing and reads only what the page names (a published release, or an archive through
 * the URL proxy, which stays behind Access).
 */
export function previewPlayEmbedAccessApplication(playHost: string, policyId: string) {
  const paths = previewPlayEmbedAccessPaths(playHost);
  return {
    type: 'self_hosted',
    name: PREVIEW_PLAY_EMBED_ACCESS_APP_NAME,
    domain: paths[0],
    destinations: paths.map((uri) => ({ type: 'public', uri })),
    app_launcher_visible: false,
    session_duration: '24h',
    policies: [{ id: policyId, precedence: 1 }],
  };
}
