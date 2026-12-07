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
