import { html, nothing, type TemplateResult } from 'lit';
import { ifDefined } from 'lit/directives/if-defined.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { dialogCloseTemplate } from './dialog-template.ts';
import type { Locale } from './locale.ts';

const ICONS = {
  passkey:
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/></svg>',
  google:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z"/></svg>',
  discord:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#5865F2" d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.3 18.3 0 0 0-5.6 0L8.6 3a19.7 19.7 0 0 0-4.9 1.5A20.3 20.3 0 0 0 .1 18a19.9 19.9 0 0 0 6 3l1.3-2.1a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.8 19.8 0 0 0 6-3 20.2 20.2 0 0 0-3.6-13.6zM8 15.3c-1.2 0-2.2-1.1-2.2-2.4 0-1.4 1-2.5 2.2-2.5s2.2 1.1 2.2 2.5c0 1.3-1 2.4-2.2 2.4zm8 0c-1.2 0-2.2-1.1-2.2-2.4 0-1.4 1-2.5 2.2-2.5s2.2 1.1 2.2 2.5c0 1.3-1 2.4-2.2 2.4z"/></svg>',
} as const;
const TEXT = {
  en: {
    signIn: 'Sign in',
    signInLead: 'Use the same account across all Be-Music services.',
    signInPasskey: 'Sign in with a passkey',
    signInGoogle: 'Sign in with Google',
    signInDiscord: 'Sign in with Discord',
    noAccount: 'Don’t have an account?',
    signUp: 'Sign up',
    cancel: 'Cancel',
    or: 'or',
    signUpLead: 'Create an account to save your play history and compete in the rankings.',
    passkeyHint: 'No email address required.',
    hasAccount: 'Already have an account?',
    keepTitle: 'Add a sign-in method',
    keepLead:
      'Add a sign-in method to your guest account to join the rankings. Next, choose a handle and display name.',
    signUpGoogle: 'Sign up with Google',
    signUpDiscord: 'Sign up with Discord',
    signUpPasskey: 'Sign up with a passkey',
  },
  ja: {
    signIn: 'ログイン',
    signInLead: 'Be-Music の共通アカウントでログインできます。',
    signInPasskey: 'パスキーでログイン',
    signInGoogle: 'Google でログイン',
    signInDiscord: 'Discord でログイン',
    noAccount: 'アカウントをお持ちでない方は',
    signUp: '新規登録',
    cancel: 'キャンセル',
    or: 'または',
    signUpLead: 'アカウントを作成すると、プレイ記録を保存したり、ランキングに参加したりできます。',
    passkeyHint: 'メールアドレスは不要です。',
    hasAccount: 'アカウントをお持ちの方は',
    keepTitle: 'ログイン方法を追加',
    keepLead:
      'ゲストアカウントにログイン方法を追加すると、ランキングに参加できます。ユーザー名と表示名は、そのあとに決めます。',
    signUpGoogle: 'Google で登録',
    signUpDiscord: 'Discord で登録',
    signUpPasskey: 'パスキーで登録',
  },
} as const;

export interface AuthButtonInput {
  label: string;
  action?: string;
  disabled?: boolean;
  method?: keyof typeof ICONS;
  type?: 'button' | 'submit';
  variant?: 'outline' | 'ghost' | 'link';
  className?: string;
}

/** Shared intent only: the application's controller performs the request or navigation. */
export function authButtonTemplate(input: AuthButtonInput): TemplateResult {
  return html`<button
    class=${input.className ?? 'btn w-full whitespace-normal'}
    type=${input.type ?? 'button'}
    ?disabled=${input.disabled === true}
    data-auth-action=${ifDefined(input.action)}
    data-variant=${ifDefined(input.variant)}
  >
    ${input.method === undefined ? nothing : html`<span class="inline-flex size-4 shrink-0 [&>svg]:size-4" aria-hidden="true">${unsafeHTML(ICONS[input.method])}</span>`}${input.label}
  </button>`;
}

/** One localized panel for sign-in, sign-up, or keeping the current anonymous account. */
export function authPanelTemplate(input: {
  id: string;
  locale: Locale;
  mode: 'sign-in' | 'sign-up' | 'keep';
}): TemplateResult {
  const t = TEXT[input.locale];
  const signingIn = input.mode === 'sign-in';
  const title = signingIn ? t.signIn : input.mode === 'keep' ? t.keepTitle : t.signUp;
  const lead = signingIn ? t.signInLead : input.mode === 'keep' ? t.keepLead : t.signUpLead;
  const heading = html`<header class="space-y-1">
    <h2 class="text-lg font-semibold" id=${input.id + '-title'}>${title}</h2>
    <p class="text-muted-foreground text-sm">${lead}</p>
  </header>`;
  const providers = html`<div class="account-providers grid gap-3">
    ${(['google', 'discord'] as const).map((method) =>
      authButtonTemplate({
        method,
        variant: 'outline',
        action: `${signingIn ? 'sign-in' : 'sign-up'}-${method}`,
        label: signingIn
          ? method === 'google'
            ? t.signInGoogle
            : t.signInDiscord
          : method === 'google'
            ? t.signUpGoogle
            : t.signUpDiscord,
      }),
    )}
  </div>`;
  // Basecoat's separator; its label masks the rule with the dialog's popover colour rather than the page's.
  const divider = html`<div class="field-separator">
    <hr class="my-0" role="separator" />
    <span class="bg-popover">${t.or}</span>
  </div>`;
  const status = html`<be-music-status
    class="text-destructive text-sm"
    data-auth-status
    role="status"
    hidden
  ></be-music-status>`;
  const cancel = authButtonTemplate({ action: 'close', label: t.cancel, variant: 'outline', className: 'btn' });
  const passkey = authButtonTemplate({
    action: signingIn ? 'sign-in' : 'sign-up',
    method: 'passkey',
    label: signingIn ? t.signInPasskey : t.signUpPasskey,
  });
  return html`<div class="account-dialog-body whitespace-normal max-h-[calc(100dvh-4rem)] space-y-4 overflow-y-auto">
    ${heading}
    <section class="grid gap-3">
      ${
        input.mode === 'sign-up'
          ? html`<div class="space-y-1">
              ${passkey}
              <p class="text-muted-foreground text-center text-xs">${t.passkeyHint}</p>
            </div>`
          : passkey
      }
      ${divider}${providers}${status}
    </section>
    ${
      input.mode === 'keep'
        ? html`<footer class="flex justify-end gap-2">${cancel}</footer>`
        : html` <footer class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-x-1 text-sm">
              <span class="text-muted-foreground">${signingIn ? t.noAccount : t.hasAccount}</span>
              ${authButtonTemplate({ action: signingIn ? 'open-sign-up' : 'open-sign-in', label: signingIn ? t.signUp : t.signIn, variant: 'link', className: 'btn px-0 font-semibold' })}
            </div>
            ${cancel}
          </footer>`
    }
    ${dialogCloseTemplate(t.cancel)}
  </div>`;
}
