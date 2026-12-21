const MAX_URL_LENGTH = 2000;

/** Why a URL cannot be registered. */
export type ExternalURLProblem = 'invalid' | 'not-https' | 'credentials' | 'private-host' | 'secret';

/** Query parameters that carry a secret: a URL with one would spread it to every synced browser. */
const SECRET_PARAMETERS =
  /^(?:(?:access|refresh|id)[-_]?token|client[-_]?secret|token|auth|authorization|api[-_]?key|key|secret|password|passwd|sig|signature|x-amz-signature|x-amz-credential|x-goog-signature|x-goog-credential|session)$/i;

function isPrivateIPv4(host: string): boolean {
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/** Whether a host names this machine, the local network or a reserved address, rather than a public server. */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[')) {
    // Every IPv6 literal: loopback, link-local and unique-local ones are private, and public servers use names.
    return true;
  }
  if (/^\d+(?:\.\d+){3}$/.test(host)) return isPrivateIPv4(host);
  if (/^[\d.]+$/.test(host) || /^0x/i.test(host)) return true;
  if (!host.includes('.')) return true;
  return /(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp|test|example|invalid|home\.arpa)$/.test(host);
}

/**
 * The URL as it is registered: HTTPS on a public host, without credentials, a fragment or a secret in its query; or
 * why it cannot be.
 */
export function checkExternalURL(
  input: string,
): { ok: true; url: string } | { ok: false; problem: ExternalURLProblem } {
  const text = input.trim();
  if (text === '' || text.length > MAX_URL_LENGTH) return { ok: false, problem: 'invalid' };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, problem: 'invalid' };
  }
  if (url.protocol !== 'https:') return { ok: false, problem: 'not-https' };
  if (url.username !== '' || url.password !== '') return { ok: false, problem: 'credentials' };
  if (isPrivateHost(url.hostname)) return { ok: false, problem: 'private-host' };
  for (const name of url.searchParams.keys()) {
    if (SECRET_PARAMETERS.test(name)) return { ok: false, problem: 'secret' };
  }
  url.hash = '';
  return { ok: true, url: url.href };
}
