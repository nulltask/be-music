import { html, nothing, type TemplateResult } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { resolveAccountIdentity, type ServiceAccountIdentity } from './account-model.ts';
import type { Locale } from './locale.ts';

/**
 * An avatar: Basecoat's `.avatar`, the one avatar style every service and the player share, with a hairline border
 * that follows its shape. A user's is a circle; a group's (`shape: 'squircle'`, a Registry Team) is a squircle. A non-square image is cropped to the square (`object-cover`), never
 * stretched. `size` sets the box; a `className` size utility on the wrapper still wins. Upload and image fallback URLs
 * belong to the application.
 */
export function avatarTemplate(input: {
  src?: string;
  size: number;
  className?: string;
  alt?: string;
  /** `squircle` for a group such as a Team; a person's avatar is a circle. */
  shape?: 'circle' | 'squircle';
}): TemplateResult {
  return input.src === undefined
    ? html``
    : html`<span
        class=${`avatar bg-muted${input.className ? ` ${input.className}` : ''}`}
        data-shape=${input.shape === 'squircle' ? 'squircle' : nothing}
        style=${`inline-size:${input.size}px;block-size:${input.size}px`}
        ><img
          src=${input.src}
          width=${input.size}
          height=${input.size}
          alt=${input.alt ?? ''}
          loading="lazy"
          decoding="async"
      /></span>`;
}

/** Lucide's `circle-user`, for an account without an avatar. */
const USER_ICON =
  '<svg class="lucide lucide-circle-user" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3"/><path d="M7 20.662V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.662"/></svg>';

/**
 * The avatar alone for a header, or an expanded account summary. The header's control names the account itself, in its
 * accessible name and its tooltip (`resolveAccountIdentity`).
 */
export function accountIdentityTemplate(input: {
  account: ServiceAccountIdentity;
  locale: Locale;
  variant?: 'compact' | 'detail';
  showAvatar?: boolean;
}): TemplateResult {
  if (input.variant === 'compact')
    return input.account.avatarURL === undefined
      ? html`<span class="inline-flex shrink-0 [&>svg]:size-6" aria-hidden="true">${unsafeHTML(USER_ICON)}</span>`
      : avatarTemplate({ src: input.account.avatarURL, size: 24 });
  const view = resolveAccountIdentity(input.account, input.locale);
  const avatar = input.showAvatar === false ? nothing : avatarTemplate({ src: input.account.avatarURL, size: 40 });
  return html`<div class="flex min-w-0 items-center gap-3" data-account-identity>
    ${avatar}
    <div class="min-w-0">
      <div class="flex flex-wrap items-center gap-2">
        <span class="truncate font-medium">${input.account.displayName}</span>
        ${input.account.anonymous ? html`<span class="badge" data-variant="outline">${view.guest}</span>` : nothing}
      </div>
      ${input.account.handle === '' ? nothing : html`<div class="text-muted-foreground truncate text-xs">${view.label}</div>`}
    </div>
  </div>`;
}
