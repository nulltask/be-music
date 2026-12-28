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
    loading: 'Loading your Scoreboard records…',
    signedOut: 'Sign in to the Scoreboard to see your plays here.',
    unavailable: 'Could not load your records. Check the Scoreboard for details.',
    plays: 'Plays',
    playsThisWeek: 'Plays this week',
    charts: 'Charts played',
    first: 'Play your first track',
    hint: 'Turn on score submission in Play to see your records here.',
    start: 'Open Play',
    signIn: 'Sign in to Scoreboard',
    view: 'View your player page',
    playTime: 'Play time',
    lastPlayed: 'Last played',
    hoursMinutes: (hours: number, minutes: number) => (hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`),
  },
  ja: {
    loading: 'Scoreboard を読み込み中…',
    signedOut: 'Scoreboard にログインすると、プレイの記録がここに表示されます。',
    unavailable: '記録を読み込めませんでした。Scoreboard でご確認ください。',
    plays: 'プレイ回数',
    playsThisWeek: '今週のプレイ',
    charts: 'プレイした譜面',
    first: '最初の1曲をプレイしよう',
    hint: 'Play でスコアの送信をオンにすると、ここにプレイの記録が表示されます。',
    start: 'Play を開く',
    signIn: 'Scoreboard にログイン',
    view: 'プレイヤーページを見る',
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
  date?: boolean;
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
    { label: t.playTime, value: formatPlayTime(summary.playTimeMs, locale), href },
  ];
  if (summary.lastPlayedAt !== null) {
    const day = new Intl.DateTimeFormat(locale === 'ja' ? 'ja-JP' : 'en-US', { dateStyle: 'medium', timeZone });
    items.push({ label: t.lastPlayed, value: day.format(summary.lastPlayedAt), href, date: true });
  }
  return items;
}

/** The card's body for a state; the card's heading and Scoreboard link are the server's. */
export function scoreboardSummaryTemplate(
  state: ScoreboardSummaryState,
  locale: Locale,
  scoreboardOrigin: string,
  playOrigin: string,
): TemplateResult {
  const t = TEXT[locale];
  if (state.kind === 'loading') return html`<p class="text-muted-foreground text-sm" role="status">${t.loading}</p>`;
  if (state.kind === 'signed-out')
    return html`<p class="text-muted-foreground text-sm">${t.signedOut}</p>
      <a data-link class="mt-3 inline-block text-sm" href=${new URL('/api/auth/sign-in', scoreboardOrigin).href}
        >${t.signIn} →</a
      >`;
  if (state.kind === 'unavailable') return html`<p class="text-muted-foreground text-sm">${t.unavailable}</p>`;
  if (!state.summary.plays)
    return html`<div class="bg-muted/60 grid gap-3 rounded-lg p-5">
      <p class="font-semibold">${t.first}</p>
      <p class="text-muted-foreground text-sm leading-relaxed text-pretty">${t.hint}</p>
      <a class="btn mt-2 w-fit no-underline" data-variant="outline" href=${playOrigin}>${t.start} →</a>
    </div>`;
  const items = scoreboardSummaryItems(state.summary, locale, scoreboardOrigin);
  return html`<dl class="grid grid-cols-2 gap-x-3 gap-y-5">
      ${items.map(
        (item) =>
          html`<div
            class=${item.date ? 'col-span-2 flex flex-wrap items-center justify-between gap-2 border-t pt-4 text-sm' : 'grid gap-1'}
          >
            <dt class="text-muted-foreground text-sm">${item.label}</dt>
            <dd class=${item.date ? 'font-medium' : 'text-xl font-semibold tabular-nums'}>
              <a class="no-underline" href=${item.href}>${item.value}</a>
            </dd>
          </div>`,
      )}
    </dl>
    <a data-link class="mt-5 inline-block text-sm" href=${items[0]!.href}>${t.view} →</a>`;
}
