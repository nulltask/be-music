/** Longest `User-Agent` stored with a play. Browsers send well under this; the rest of a longer one is dropped. */
export const USER_AGENT_MAX_LENGTH = 512;

/** The `User-Agent` a submission is stored with, or undefined when the request names none. Self-reported by the client. */
export function submittingUserAgent(headers: Headers): string | undefined {
  return headers.get('user-agent')?.trim().slice(0, USER_AGENT_MAX_LENGTH) || undefined;
}
