import { html, type TemplateResult } from 'lit';
import type { Locale } from '@be-music/service-web-theme';

/** What the Scoreboard's `GET /api/v0/me/summary` answers (docs/scoreboard.md section 8). */
export interface ScoreboardSummary {
  accountId: string;
  handle: string;
  plays: number;
  charts: number;
  playsThisWeek: number;
  playTimeMs: number;
  courseRuns: number;
  lastPlayedAt: number | null;
}

/** Where the Dashboard's Scoreboard card stands: reading, the totals, signed out of the Scoreboard, or no answer. */
export type ScoreboardSummaryState =
  | { kind: 'loading' }
  | { kind: 'ready'; summary: ScoreboardSummary }
  | { kind: 'signed-out' }
  | { kind: 'unavailable' };

const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

/** A summary from an answer's body, or undefined when it is not one. */
export function parseScoreboardSummary(body: unknown): ScoreboardSummary | undefined {
  const value = body as Record<string, unknown> | null;
  if (typeof value?.accountId !== 'string' || typeof value.handle !== 'string') return undefined;
  const plays = count(value.plays);
  const charts = count(value.charts);
  const playsThisWeek = count(value.playsThisWeek);
  const playTimeMs = count(value.playTimeMs);
  const courseRuns = count(value.courseRuns);
  const lastPlayedAt = value.lastPlayedAt === null ? null : count(value.lastPlayedAt);
  if (
    plays === undefined ||
    charts === undefined ||
    playsThisWeek === undefined ||
    playTimeMs === undefined ||
    courseRuns === undefined ||
    lastPlayedAt === undefined
  )
    return undefined;
  return {
    accountId: value.accountId,
    handle: value.handle,
    plays,
    charts,
    playsThisWeek,
    playTimeMs,
    courseRuns,
    lastPlayedAt,
  };
}

/**
 * What the card shows for an answer: a summary only of the Account signed in to the Dashboard, so a Scoreboard
 * session of another Account shows nothing of it.
 */
export function scoreboardSummaryState(status: number, body: unknown, accountId: string): ScoreboardSummaryState {
  if (status === 401) return { kind: 'signed-out' };
  if (status !== 200) return { kind: 'unavailable' };
  const summary = parseScoreboardSummary(body);
  if (summary === undefined) return { kind: 'unavailable' };
  return summary.accountId === accountId ? { kind: 'ready', summary } : { kind: 'signed-out' };
}

const TEXT = {
  en: {
    loading: 'Reading the Scoreboard…',
    signedOut: 'Sign in to the Scoreboard to see your plays here.',
    unavailable: 'The Scoreboard did not answer. Your records are on the Scoreboard.',
    plays: 'Plays',
    playsThisWeek: 'Plays this week',
    charts: 'Charts played',
    courseRuns: 'Course runs',
    playTime: 'Play time',
    lastPlayed: 'Last played',
    hoursMinutes: (hours: number, minutes: number) => (hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`),
  },
  ja: {
    loading: 'Scoreboard を読み込み中…',
    signedOut: 'Scoreboard にログインすると、プレイの記録がここに表示されます。',
    unavailable: 'Scoreboard が応答しませんでした。記録は Scoreboard で確認できます。',
    plays: 'プレイ回数',
    playsThisWeek: '今週のプレイ',
    charts: 'プレイした譜面',
    courseRuns: 'コースのプレイ',
    playTime: 'プレイ時間',
    lastPlayed: '最後のプレイ',
    hoursMinutes: (hours: number, minutes: number) => (hours > 0 ? `${hours}時間${minutes}分` : `${minutes}分`),
  },
} as const;

/** One figure of the card: its label, its value as shown, and the page with the details. */
export interface ScoreboardSummaryItem {
  label: string;
  value: string;
  href: string;
}

/** Play time as hours and minutes, rounded down to the minute. */
export function formatPlayTime(ms: number, locale: Locale): string {
  const minutes = Math.floor(ms / 60_000);
  return TEXT[locale].hoursMinutes(Math.floor(minutes / 60), minutes % 60);
}

/**
 * The card's figures, each linking to the player's page on the Scoreboard. `timeZone` is the viewer's, left out in
 * the browser; the last play is left out until there is one.
 */
export function scoreboardSummaryItems(
  summary: ScoreboardSummary,
  locale: Locale,
  scoreboardOrigin: string,
  timeZone?: string,
): ScoreboardSummaryItem[] {
  const t = TEXT[locale];
  const href = new URL(`/players/${encodeURIComponent(summary.handle)}`, scoreboardOrigin).href;
  const number = (value: number) => value.toLocaleString(locale === 'ja' ? 'ja-JP' : 'en-US');
  const items: ScoreboardSummaryItem[] = [
    { label: t.plays, value: number(summary.plays), href },
    { label: t.playsThisWeek, value: number(summary.playsThisWeek), href },
    { label: t.charts, value: number(summary.charts), href },
    { label: t.courseRuns, value: number(summary.courseRuns), href },
    { label: t.playTime, value: formatPlayTime(summary.playTimeMs, locale), href },
  ];
  if (summary.lastPlayedAt !== null) {
    const day = new Intl.DateTimeFormat(locale === 'ja' ? 'ja-JP' : 'en-US', { dateStyle: 'medium', timeZone });
    items.push({ label: t.lastPlayed, value: day.format(summary.lastPlayedAt), href });
  }
  return items;
}

/** The card's body for a state; the card's heading and Scoreboard link are the server's. */
export function scoreboardSummaryTemplate(
  state: ScoreboardSummaryState,
  locale: Locale,
  scoreboardOrigin: string,
): TemplateResult {
  const t = TEXT[locale];
  if (state.kind === 'loading') return html`<p class="text-muted-foreground text-sm" role="status">${t.loading}</p>`;
  if (state.kind === 'signed-out') return html`<p class="text-muted-foreground text-sm">${t.signedOut}</p>`;
  if (state.kind === 'unavailable') return html`<p class="text-muted-foreground text-sm">${t.unavailable}</p>`;
  return html`<dl class="grid grid-cols-2 gap-3 sm:grid-cols-3">
    ${scoreboardSummaryItems(state.summary, locale, scoreboardOrigin).map(
      (item) =>
        html`<div class="grid gap-1">
          <dt class="text-muted-foreground text-xs">${item.label}</dt>
          <dd class="text-lg font-semibold"><a class="no-underline" href=${item.href}>${item.value}</a></dd>
        </div>`,
    )}
  </dl>`;
}
