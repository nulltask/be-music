/**
 * What Accounts tells the services about an account beside the standard claims. Accounts writes these names and the
 * services read them, so both take them from here.
 */

/**
 * The claims in both tokens. A service keeps its access token and what it reads of the ID token in one session cookie,
 * which a browser drops without a word once it is over 4096 bytes, so a token holds single values alone: whatever grows
 * with the account belongs in {@link LINKED_GUESTS_CLAIM}'s place, the UserInfo answer.
 */
export interface TokenClaims {
  /** Whether the account is a guest: it has no passkey, Google or Discord yet. */
  'https://be-music.app/anonymous': boolean;
  'https://be-music.app/passkeys': number;
  /** How many guests Accounts has merged into the account. It never goes down. */
  'https://be-music.app/linked-guest-count': number;
  name?: string;
}

/** The claim of the UserInfo answer that names those guests, by subject. */
export const LINKED_GUESTS_CLAIM = 'https://be-music.app/linked-guests';

/** What the UserInfo answer adds to the standard claims. */
export interface UserInfoClaims {
  [LINKED_GUESTS_CLAIM]: string[];
}
