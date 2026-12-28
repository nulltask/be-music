/**
 * Keeps an answer from being run, sniffed or framed as a page (docs/registry-spec.md section 9.1). Every answer beside
 * the files people uploaded carries them: the files, and also errors, redirects and preflights.
 */
export const INERT_HEADERS = {
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; sandbox",
  'referrer-policy': 'no-referrer',
} as const;
