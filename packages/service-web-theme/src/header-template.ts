import { accountIdentityTemplate } from './account-identity-template.ts';
import { brandNameTemplate } from './brand-name-template.ts';
import { notificationBellTemplate } from './notification-bell-template.ts';
import { skeletonGroupTemplate, skeletonTemplate } from './skeleton-template.ts';
import { serviceSwitcherTemplate, languageMenuTemplate, popoverTemplate } from './popover-template.ts';
import type { Locale } from './locale.ts';
import { html, nothing, type TemplateResult } from 'lit';
import { ifDefined } from 'lit/directives/if-defined.js';
import { repeat } from 'lit/directives/repeat.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import {
  resolveServiceHeader,
  type HeaderAction,
  type ServiceHeaderAccount,
  type ServiceHeaderInput,
  type ServiceHeaderView,
} from './header-model.ts';

const MENU_ITEM_CLASS =
  'hover:bg-muted focus-visible:bg-muted flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start no-underline';

/** Header markup for clients. A caller can also provide a second row of already-rendered markup. */
export function serviceHeaderTemplate(input: ServiceHeaderInput, secondaryRowHTML?: string): TemplateResult {
  const view = resolveServiceHeader(input);
  const { account, language } = view;
  return html`<header class="bg-background/90 sticky top-0 z-40 border-b backdrop-blur">
    <div class=${view.rowClass}>
      <div class="flex shrink-0 items-center gap-1 [&>.badge]:order-last max-sm:[&>.badge]:hidden">
        <a class="font-semibold tracking-tight whitespace-nowrap no-underline" href=${view.homeHref}
          >${input.services?.current === 'registry' ? brandNameTemplate(view.title) : view.title}</a
        >
        <span class=${view.badgeClass} data-variant="outline">Beta</span>
        ${serviceSwitcherTemplate({ locale: input.locale, ...input.services })}
      </div>
      <nav class="ms-auto flex items-center gap-1 whitespace-nowrap sm:gap-2" aria-label=${view.navLabel}>
        ${
          account.signedIn && input.notifications !== undefined
            ? notificationBellTemplate(input.locale, input.notifications)
            : nothing
        }
        ${
          account.loading
            ? accountLoadingTemplate(input.locale, account.loadingLabel, account.iconHTML)
            : input.account !== undefined && account.signedIn
              ? accountMenuTemplate(input.locale, input.account, view.account)
              : html`<a
                  class="btn"
                  data-size="sm"
                  data-variant="ghost"
                  data-service-header="account"
                  href=${account.href}
                  >${account.label}</a
                >`
        }
        ${repeat(view.actions, (action) => action.key, actionTemplate)}
        ${languageMenuTemplate({ label: language.label, choices: language.choices, buttonSize: 'icon-sm' })}
      </nav>
    </div>
    ${secondaryRowHTML === undefined ? nothing : unsafeHTML(secondaryRowHTML)}
  </header>`;
}

/**
 * The signed-in account control: the avatar opens a menu with who is signed in, the service's own links, Account
 * settings and Sign out, rather than going straight to Account settings.
 */
function accountMenuTemplate(
  locale: Locale,
  identity: ServiceHeaderAccount,
  account: ServiceHeaderView['account'],
): TemplateResult {
  const { links, signOut } = account.menu;
  const accountStart = links.findIndex((link) => link.key === 'dashboard' || link.key === 'account-settings');
  return popoverTemplate({
    id: 'account-menu',
    label: account.ariaLabel ?? account.label,
    tooltip: account.tooltip,
    width: 'w-64',
    trigger: html`${accountIdentityTemplate({ account: identity, locale, variant: 'compact' })}${icon(account.iconHTML, 'text-muted-foreground')}`,
    content: html`<div class="border-b px-2 py-2">
        ${accountIdentityTemplate({ account: identity, locale, showAvatar: false })}
      </div>
      <nav class="grid pt-1" aria-label=${account.ariaLabel ?? account.label} hx-boost="false">
        ${repeat(
          links,
          (link) => link.key,
          (link, index) =>
            html`${index === accountStart && index > 0 ? html`<hr class="my-1" />` : nothing}<a
                class=${MENU_ITEM_CLASS}
                href=${link.href}
                data-account-menu=${link.key}
                target=${ifDefined(link.newTab ? '_blank' : undefined)}
                rel=${ifDefined(link.newTab ? 'noopener' : undefined)}
                >${icon(link.iconHTML)}${link.label}</a
              >`,
        )}
        ${
          signOut === undefined
            ? nothing
            : signOut.formAction === undefined
              ? html`<button type="button" class=${MENU_ITEM_CLASS} data-service-header="sign-out">
                  ${icon(signOut.iconHTML)}${signOut.label}
                </button>`
              : html`<form method="post" action=${signOut.formAction}>
                  <button type="submit" class=${MENU_ITEM_CLASS} data-service-header="sign-out">
                    ${icon(signOut.iconHTML)}${signOut.label}
                  </button>
                </form>`
        }
      </nav>`,
  });
}

/**
 * The account control while the page reads who is signed in: the signed-in control's box (avatar, then the chevron), so
 * the header does not move when the account arrives. It is not a link yet.
 */
function accountLoadingTemplate(locale: Locale, label: string, chevronHTML: string): TemplateResult {
  return html`<span
    class="btn pointer-events-none"
    data-size="sm"
    data-variant="ghost"
    data-service-header="account-loading"
    >${skeletonGroupTemplate({
      locale,
      label,
      content: skeletonTemplate({ shape: 'circle', width: 24 }),
    })}${icon(chevronHTML, 'text-muted-foreground')}</span
  >`;
}

function icon(svg: string, className = ''): TemplateResult {
  return html`<span class=${`inline-flex shrink-0 [&>svg]:size-4${className ? ` ${className}` : ''}`} aria-hidden="true"
    >${unsafeHTML(svg)}</span
  >`;
}

function actionTemplate(action: HeaderAction): TemplateResult {
  if (action.href !== undefined)
    // Below `md` the link is only an icon, so its name shows on hover; from `md` up the name is beside the icon.
    return html`<a
      class="btn md:before:hidden md:after:hidden"
      data-size="sm"
      href=${action.href}
      data-tooltip=${action.label}
      data-side="bottom"
      aria-label=${action.label}
      >${icon(action.iconHTML)}<span class="hidden md:inline">${action.label}</span></a
    >`;
  return html`<button
    type="button"
    class="btn"
    data-size="icon-sm"
    data-service-header=${action.key}
    aria-haspopup=${ifDefined(action.dialog === undefined ? undefined : 'dialog')}
    aria-controls=${ifDefined(action.dialog)}
    data-tooltip=${action.label}
    data-side="bottom"
    aria-label=${action.label}
    aria-expanded=${ifDefined(action.expanded === undefined ? undefined : String(action.expanded))}
    aria-pressed=${ifDefined(action.pressed === undefined ? undefined : String(action.pressed))}
  >
    ${icon(action.iconHTML)}
  </button>`;
}

export function serviceSkipLinkTemplate(locale: Locale): TemplateResult {
  return html`<a
    class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
    href="#main"
    >${locale === 'ja' ? '本文へ移動' : 'Skip to content'}</a
  >`;
}
