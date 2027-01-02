import type { Locale } from '@be-music/service-web-theme';
import { html, type TemplateResult } from '@be-music/service-web-theme/server';
import { PUSH_KINDS_PATH } from './paths.ts';
import { listMutedKinds } from './store.ts';
import { readVapidKey } from './web-push.ts';

/** A kind in words, for its push setting. */
export interface KindLabel {
  kind: string;
  label: string;
}

const TEXT = {
  en: {
    title: 'Push notifications',
    lead: 'Get notified in this browser even while the page is closed.',
    unavailable: 'Push notifications are not available here. Notifications still appear under the bell in the header.',
    kinds: 'Notification types',
    kindsLead: 'Your choices apply to all browsers. All notifications still appear under the bell in the header.',
    save: 'Save notification types',
  },
  ja: {
    title: 'Push 通知',
    lead: 'ページを閉じていても、このブラウザで通知を受け取れます。',
    unavailable: '現在、Push 通知は利用できません。通知は、ヘッダーのベルから確認できます。',
    kinds: '受け取る通知の種類',
    kindsLead: 'Push を有効にしたすべてのブラウザに適用されます。オフにした通知も、ヘッダーのベルには表示されます。',
    save: '通知の種類を保存',
  },
} as const;

export const pushSettingsTitle = (locale: Locale): string => TEXT[locale].title;

export interface PushSettingsPageOptions {
  DB: D1Database;
  accountId: string;
  locale: Locale;
  kinds: readonly KindLabel[];
  /** The `VAPID_KEY` secret; without it the page says that the service cannot push. */
  vapidKey: string | undefined;
}

/** The page of the push settings. The notifications themselves are under the header's bell. */
export async function pushSettingsPage(options: PushSettingsPageOptions): Promise<TemplateResult> {
  const { DB, accountId, locale, kinds, vapidKey } = options;
  const t = TEXT[locale];
  if (vapidKey === undefined)
    return html`<div class="grid gap-4">
      <h1 class="text-2xl font-semibold tracking-tight">${t.title}</h1>
      <p class="text-muted-foreground text-sm">${t.unavailable}</p>
    </div>`;
  const [muted, key] = await Promise.all([listMutedKinds(DB, accountId), readVapidKey(vapidKey)]);
  return html`<form method="post" action=${PUSH_KINDS_PATH} hx-boost="false" data-push-settings>
    <be-music-push-settings public-key=${key.publicKey} locale=${locale}>
      <h1 slot="heading" class="text-2xl font-semibold tracking-tight">${t.title}</h1>
      <p slot="lead" class="text-muted-foreground text-sm">${t.lead}</p>
      <fieldset class="grid gap-2 text-sm">
        <legend class="mb-1 font-medium">${t.kinds}</legend>
        <p class="text-muted-foreground">${t.kindsLead}</p>
        ${kinds.map(
          ({ kind, label }) =>
            html`<label class="flex w-fit items-center gap-2"
              ><input
                class="input"
                type="checkbox"
                name="kind"
                value=${kind}
                ?checked=${!muted.has(kind)}
              />${label}</label
            >`,
        )}
      </fieldset>
      <button slot="save" class="btn" data-size="sm" data-variant="outline" type="submit">${t.save}</button>
    </be-music-push-settings>
  </form>`;
}
