import { ExternalLink, LoaderCircle } from 'lucide-static';
import { Icon } from './components/icon.ts';
import type { PageContent } from './template.ts';
import { html, nothing, renderHTML } from '@be-music/service-web-theme/server';
import { GENERATED_AVATAR_VERSION } from '../avatars.ts';
import { Avatar } from './components/basics.ts';
import { Layout, PageHeader } from './layout.ts';
import { meta, PAGE_CACHE, pageMessages, type PageContext } from './page.ts';

function Card(props: { title: string; description?: string; children: PageContent }) {
  return html`<section class="card gap-4" data-size="sm">
    <header>
      <h2>${props.title}</h2>
      ${props.description !== undefined ? html`<p>${props.description}</p>` : null}
    </header>
    <div class="space-y-4 px-4">${props.children}</div>
  </section>`;
}

/**
 * The signed-in player's settings: handle, display name, avatar and passkeys. The forms and buttons are wired by the
 * client script (client/main.ts), which calls the account API; signed out, the page offers the passkey sign-in.
 */
export async function settingsPage(c: PageContext<'/settings'>) {
  const viewer = c.get('viewer');
  c.header('cache-control', PAGE_CACHE);
  const t = pageMessages(c).settings;
  const pageMeta = meta(c, t.title, t.description, [{ label: t.title, kind: 'settings' }]);
  if (viewer === null) {
    return c.html(
      renderHTML(
        Layout({
          meta: pageMeta,
          children: html`${PageHeader({ title: t.title, kind: 'settings', children: html`${t.signedOutLead}` })}${Card({
            title: t.signInTitle,
            description: t.signInLead,
            children: html`<button type="button" class="btn" data-account-action="open-sign-in">${t.signIn}</button>`,
          })}`,
        }),
      ),
    );
  }
  if (c.env.AUTH_ISSUER) return c.redirect(new URL('/account', c.env.AUTH_ISSUER).href, 302);
  const hasUpload = !viewer.avatarUrl.endsWith(`?v=${GENERATED_AVATAR_VERSION}`);
  return c.html(
    renderHTML(
      Layout({
        meta: pageMeta,
        children: html`${PageHeader({
            title: t.title,
            kind: 'settings',
            children: html`${t.signedInAs(viewer.handle)}${viewer.anonymous ? t.anonymousSuffix : ''}`,
          })}<be-music-status
            class="text-destructive text-sm"
            data-settings-status
            role="status"
            hidden
          ></be-music-status
          >${Card({
            title: t.profile,
            description: t.profileLead,
            children: html`<form class="grid gap-4 sm:max-w-md" data-profile-form novalidate>
              <div class="grid gap-2">
                <label class="label" for="settings-handle">${t.handle}</label
                ><input
                  class="input"
                  id="settings-handle"
                  aria-describedby="settings-handle-hint settings-handle-error"
                  name="handle"
                  value=${viewer.handle ?? nothing}
                  required
                  minlength=${3}
                  pattern="[A-Za-z0-9_]{3,15}"
                  autocomplete="username"
                  spellcheck=${false}
                />
                <be-music-status
                  id="settings-handle-error"
                  class="text-destructive text-sm"
                  role="status"
                  hidden
                ></be-music-status>
                <p id="settings-handle-hint" class="text-muted-foreground text-xs">${t.handleHint}</p>
              </div>
              <div class="grid gap-2">
                <label class="label" for="settings-name">${t.name}</label
                ><input
                  class="input"
                  id="settings-name"
                  aria-describedby="settings-name-hint settings-name-error"
                  name="displayName"
                  value=${viewer.displayName ?? nothing}
                  required
                  autocomplete="nickname"
                />
                <be-music-status
                  id="settings-name-error"
                  class="text-destructive text-sm"
                  role="status"
                  hidden
                ></be-music-status>
                <p id="settings-name-hint" class="text-muted-foreground text-xs">${t.nameHint}</p>
              </div>
              <div><button type="submit" class="btn">${t.save}</button></div>
            </form>`,
          })}${Card({
            title: t.avatar,
            description: t.avatarLead,
            children: html`<div class="flex flex-wrap items-center gap-4">
              ${Avatar({ src: viewer.avatarUrl, size: 96 })}
              <div class="min-w-0 flex-1 space-y-2" data-avatar-controls>
                <fieldset class="flex flex-wrap items-center gap-2" aria-label=${t.avatar}>
                  <label
                    class="btn group has-disabled:opacity-50 has-focus-visible:ring-2"
                    data-variant="outline"
                    data-avatar-action="upload"
                  >
                    <span class="group-aria-busy:hidden">${t.upload}</span>
                    <span class="hidden items-center gap-2 group-aria-busy:inline-flex"
                      >${Icon({ svg: LoaderCircle, class: 'motion-safe:animate-spin' })}${t.uploading}</span
                    >
                    <input
                      type="file"
                      class="sr-only"
                      accept="image/png,image/jpeg,image/webp,image/*"
                      data-avatar-input
                      aria-describedby="avatar-error"
                    />
                  </label>
                  ${
                    hasUpload
                      ? html`<button
                          type="button"
                          class="btn group"
                          data-variant="ghost"
                          data-avatar-action="reset"
                          data-account-action="remove-avatar"
                          aria-describedby="avatar-error"
                        >
                          <span class="group-aria-busy:hidden">${t.useGenerated}</span>
                          <span class="hidden items-center gap-2 group-aria-busy:inline-flex"
                            >${Icon({ svg: LoaderCircle, class: 'motion-safe:animate-spin' })}${t.resetting}</span
                          >
                        </button>`
                      : nothing
                  }
                </fieldset>
                <be-music-status
                  class="text-destructive text-sm"
                  id="avatar-error"
                  role="status"
                  hidden
                ></be-music-status>
              </div>
            </div>`,
          })}${Card({
            title: viewer.anonymous ? t.guestTitle : t.passkeys,
            description: viewer.anonymous
              ? t.passkeysAnonymous
              : viewer.passkeys > 0
                ? t.passkeysCount(viewer.passkeys)
                : t.noPasskeys,
            children: html`<div>
              <button
                type="button"
                class="btn"
                data-variant=${viewer.anonymous ? 'primary' : 'outline'}
                data-account-action="create-passkey"
              >
                ${viewer.anonymous ? t.keepAccount : viewer.passkeys > 0 ? t.managePasskeys : t.addPasskey}
                ${Icon({ svg: ExternalLink })}
              </button>
              ${viewer.anonymous ? html`<p class="text-muted-foreground mt-2 text-sm">${t.guestMethods}</p>` : nothing}
            </div>`,
          })}`,
      }),
    ),
  );
}
