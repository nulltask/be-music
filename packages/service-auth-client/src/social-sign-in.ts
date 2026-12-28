/** Authorization parameter the Accounts sign-in page reads to start Google or Discord. */
export const SOCIAL_SIGN_IN_PARAM = 'sign_in_method';

/**
 * Asks for an account other than the guest's: on a service's sign-in URL, and from there on the Accounts authorization
 * request. Accounts then shows its sign-in page to a guest; a kept account signs in at once, as without it.
 */
export const CHOOSE_ACCOUNT_PARAM = 'choose_account';

/** A provider Accounts can start from the sign-in page. Passkeys stay a click on that page. */
export type SocialSignInMethod = 'google' | 'discord';

/** Google or Discord, when `value` names one. Anything else is ignored. */
export function socialSignInMethod(value: string | null | undefined): SocialSignInMethod | undefined {
  return value === 'google' || value === 'discord' ? value : undefined;
}

/**
 * The relying party's sign-in URL. `method` asks Accounts to start that provider after the same
 * OIDC redirect a passkey sign-in uses.
 */
export function accountSignInPath(returnTo: string, method?: SocialSignInMethod): string {
  const params = new URLSearchParams();
  if (returnTo !== '') params.set('returnTo', returnTo);
  if (method !== undefined) params.set('method', method);
  const query = params.toString();
  return query === '' ? '/api/auth/sign-in' : `/api/auth/sign-in?${query}`;
}

/** Copies a requested provider onto the Accounts authorization URL. Unknown values are left off. */
export function applySocialSignInMethod(target: URL, method: string | null | undefined): void {
  const social = socialSignInMethod(method);
  if (social !== undefined) target.searchParams.set(SOCIAL_SIGN_IN_PARAM, social);
}

/**
 * The provider the Accounts sign-in page should start immediately. An error or a missing button stays on the page; an
 * account that only needs Continue has no button that signs in with a provider.
 */
export function socialSignInToStart(input: {
  pathname: string;
  search: string;
  providerConfigured: boolean;
}): SocialSignInMethod | undefined {
  if (input.pathname !== '/sign-in' || !input.providerConfigured) return undefined;
  const params = new URLSearchParams(input.search.startsWith('?') ? input.search.slice(1) : input.search);
  if (params.has('error')) return undefined;
  return socialSignInMethod(params.get(SOCIAL_SIGN_IN_PARAM));
}
