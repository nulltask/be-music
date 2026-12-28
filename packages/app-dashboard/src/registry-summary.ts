import { html, type TemplateResult } from 'lit';
import type { Locale } from '@be-music/service-web-theme';

/** What the Registry's `GET /v0/me/summary` answers (docs/registry-spec.md section 3.1). */
export interface RegistrySummary {
  accountId: string;
  drafts: { inProgress: number; needsAttention: number };
  failedJobs: number;
  published: { releases: number; packages: number; courses: number; tables: number };
  openReports: number;
  subscriptions: { total: number; updated: number };
}

/** Where the Dashboard's Registry card stands: reading, the totals, signed out of the Registry, or no answer. */
export type RegistrySummaryState =
  | { kind: 'loading' }
  | { kind: 'ready'; summary: RegistrySummary }
  | { kind: 'signed-out' }
  | { kind: 'unavailable' };

const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

/** A summary from an answer's body, or undefined when it is not one. */
export function parseRegistrySummary(body: unknown): RegistrySummary | undefined {
  const value = body as Record<string, any> | null;
  if (typeof value?.accountId !== 'string') return undefined;
  const numbers = [
    count(value.drafts?.inProgress),
    count(value.drafts?.needsAttention),
    count(value.failedJobs),
    count(value.published?.releases),
    // `compilations` until the Registry renamed Compilations to Packages; the Dashboard deploys before the Registry.
    count(value.published?.packages ?? value.published?.compilations),
    count(value.published?.courses),
    count(value.published?.tables),
    count(value.openReports),
    count(value.subscriptions?.total),
    count(value.subscriptions?.updated),
  ];
  if (numbers.some((number) => number === undefined)) return undefined;
  const [inProgress, needsAttention, failedJobs, releases, packages, courses, tables, openReports, total, updated] =
    numbers as number[];
  return {
    accountId: value.accountId,
    drafts: { inProgress: inProgress!, needsAttention: needsAttention! },
    failedJobs: failedJobs!,
    published: { releases: releases!, packages: packages!, courses: courses!, tables: tables! },
    openReports: openReports!,
    subscriptions: { total: total!, updated: updated! },
  };
}

/**
 * What the card shows for an answer: a summary only of the Account signed in to the Dashboard, so a Registry session
 * of another Account shows nothing of it.
 */
export function registrySummaryState(status: number, body: unknown, accountId: string): RegistrySummaryState {
  if (status === 401) return { kind: 'signed-out' };
  if (status !== 200) return { kind: 'unavailable' };
  const summary = parseRegistrySummary(body);
  if (summary === undefined) return { kind: 'unavailable' };
  return summary.accountId === accountId ? { kind: 'ready', summary } : { kind: 'signed-out' };
}

const TEXT = {
  en: {
    loading: 'Loading your Registry summary…',
    signedOut: 'Sign in to the Registry to see your drafts and releases here.',
    unavailable: 'Could not load your summary. Check your drafts and releases in the Registry.',
    drafts: 'Drafts in progress',
    needsAttention: 'Drafts to fix',
    failedJobs: 'Failed jobs',
    releases: 'Releases',
    packages: 'Packages',
    signIn: 'Sign in to Registry',
    browse: 'Find tracks',
    publish: 'Open Studio',
    library: 'Library',
    works: 'Publishing',
    libraryHint: 'Add tracks in Registry to find them in Play.',
    worksHint: 'Upload your first track and share it from Studio.',
    openReports: 'Open reports',
    subscriptions: 'In your library',
    updated: 'Updated this week',
  },
  ja: {
    loading: 'Registry を読み込み中…',
    signedOut: 'Registry にログインすると、ライブラリと作品の公開状況が表示されます。',
    unavailable: '登録状況を読み込めませんでした。Registry でご確認ください。',
    drafts: '編集中の下書き',
    needsAttention: '修正が必要な下書き',
    failedJobs: '失敗したジョブ',
    releases: '公開済みの作品',
    packages: 'パッケージ',
    signIn: 'Registry にログイン',
    browse: '楽曲を探す',
    publish: 'Studio を開く',
    library: 'ライブラリ',
    works: '作品の公開',
    libraryHint: 'Registry で楽曲を追加すると、Play の選曲画面に並びます。',
    worksHint: 'Studio から作品をアップロードして公開できます。',
    openReports: '未対応の報告',
    subscriptions: '追加済み',
    updated: '今週の更新',
  },
} as const;

/** One figure of the card: its label, value, the page with the details, and whether it asks for attention. */
export interface RegistrySummaryItem {
  label: string;
  value: number;
  href: string;
  attention: boolean;
  library?: boolean;
}

/** The card's figures, each linking to the Registry page (or the player, for what is in the library) with the details. */
export function registrySummaryItems(
  summary: RegistrySummary,
  locale: Locale,
  origins: { registry: string; play: string },
): RegistrySummaryItem[] {
  const t = TEXT[locale];
  const registry = (path: string) => new URL(path, origins.registry).href;
  const items: RegistrySummaryItem[] = [
    { label: t.drafts, value: summary.drafts.inProgress, href: registry('/studio'), attention: false },
    { label: t.needsAttention, value: summary.drafts.needsAttention, href: registry('/studio'), attention: true },
    { label: t.failedJobs, value: summary.failedJobs, href: registry('/studio'), attention: true },
    { label: t.openReports, value: summary.openReports, href: registry('/studio'), attention: true },
    { label: t.releases, value: summary.published.releases, href: registry('/studio'), attention: false },
    { label: t.packages, value: summary.published.packages, href: registry('/packages'), attention: false },
    { label: t.subscriptions, value: summary.subscriptions.total, href: origins.play, attention: false, library: true },
    { label: t.updated, value: summary.subscriptions.updated, href: origins.play, attention: false, library: true },
  ];
  // A figure that asks for attention is shown only when there is something to attend to.
  return items.filter((item) => !item.attention || item.value > 0);
}

/** The card's body for a state; the card's heading and Registry link are the server's. */
export function registrySummaryTemplate(
  state: RegistrySummaryState,
  locale: Locale,
  origins: { registry: string; play: string },
): TemplateResult {
  const t = TEXT[locale];
  if (state.kind === 'loading') return html`<p class="text-muted-foreground text-sm" role="status">${t.loading}</p>`;
  if (state.kind === 'signed-out')
    return html`<p class="text-muted-foreground text-sm">${t.signedOut}</p>
      <a data-link class="mt-3 inline-block text-sm" href=${new URL('/api/auth/sign-in', origins.registry).href}
        >${t.signIn} →</a
      >`;
  if (state.kind === 'unavailable') return html`<p class="text-muted-foreground text-sm">${t.unavailable}</p>`;
  const items = registrySummaryItems(state.summary, locale, origins);
  return html`<div class="grid gap-5 divide-y">
    ${[true, false].map((library) => {
      const figures = items.filter((item) => Boolean(item.library) === library);
      const href = new URL(library ? '/tracks' : '/studio', origins.registry).href;
      return html`<section class="grid gap-3 first:pb-5">
        <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
          <h3 class="font-semibold">${library ? t.library : t.works}</h3>
          <a data-link href=${href}>${library ? t.browse : t.publish} →</a>
        </div>
        ${
          figures.some((item) => item.value > 0)
            ? html`<dl class="grid grid-cols-2 gap-3">
                ${figures.map(
                  (item) =>
                    html`<div class="grid gap-1">
                      <dt class="text-muted-foreground text-xs">${item.label}</dt>
                      <dd class=${item.attention ? 'text-destructive text-lg font-semibold' : 'text-lg font-semibold'}>
                        <a class="no-underline" href=${item.href}>${item.value.toLocaleString(locale)}</a>
                      </dd>
                    </div>`,
                )}
              </dl>`
            : html`<p class="text-muted-foreground text-sm leading-relaxed text-pretty">
                ${library ? t.libraryHint : t.worksHint}
              </p>`
        }
      </section>`;
    })}
  </div>`;
}
