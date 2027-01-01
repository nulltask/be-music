import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { problemExplanation, problemTitle } from '../http/problem-text.ts';
import type { Problem } from '../http/problem.ts';
import { copyButton } from './browse-pages.ts';
import { browseText } from './browse-text.ts';
import { authorSectionOf, STUDIO_PATH } from './layout.ts';
import { accountSettingsButton, signInButton } from './sign-in-page.ts';

const TEXT = {
  en: {
    back: 'Back to the previous page',
    reload: 'Reload',
    studio: 'Go to Studio',
    top: 'Go to the top page',
    technical: 'Technical details',
    code: 'Error code',
    requestId: 'Request ID',
    copyRequestId: 'Copy request ID',
    manualRequestId: 'Select and copy the request ID manually.',
  },
  ja: {
    back: '前のページに戻る',
    reload: '再読み込み',
    studio: 'Studio へ',
    top: 'トップページへ',
    technical: '技術情報',
    code: 'エラーコード',
    requestId: 'リクエスト ID',
    copyRequestId: 'リクエスト ID をコピー',
    manualRequestId: 'リクエスト ID を手動でコピーしてください。',
  },
} as const;

export interface ProblemPageInput {
  problem: Problem;
  requestId: string;
  /** The path and query asked for, where the request only read a page; `undefined` for a form. */
  path: string | undefined;
  /** The page a form was sent from, where it is known. */
  sentFrom?: string | undefined;
  signedIn: boolean;
  /** Whether the page's script runs, without which nothing copies. */
  scripted: boolean;
}

/** What a reader can do next. A form never offers a reload, which would send it again. */
function nextStep(locale: Locale, { problem, path, sentFrom, signedIn }: ProblemPageInput): TemplateResult {
  const t = TEXT[locale];
  const link = (href: string, label: string, outline = false) =>
    html`<a class="btn" data-variant=${outline ? 'outline' : nothing} href=${href}>${label}</a>`;
  const returnTo = path ?? sentFrom ?? '/';
  if (problem.code === 'account-required') return accountSettingsButton(locale);
  if (problem.code === 'sign-in-required') return signInButton(locale, returnTo);
  if (path === undefined) return sentFrom === undefined ? link('/', t.top) : link(sentFrom, t.back);
  if (problem.status === 429 || problem.status >= 500) return link(path, t.reload);
  const inStudio = authorSectionOf(new URL(path, 'http://registry.invalid').pathname) !== undefined;
  // Where to go is the same whether the page is missing or not the reader's; signing in may be what it takes.
  return html`${inStudio && signedIn ? link(STUDIO_PATH, t.studio) : link('/', t.top)}
  ${signedIn || problem.status !== 404 ? nothing : signInButton(locale, returnTo, true)}`;
}

/** The heading of a problem page, which also names its tab. */
export const problemHeading = (locale: Locale, input: ProblemPageInput): string =>
  problemTitle(locale, input.problem, input.path === undefined ? 'form' : 'page');

/**
 * A problem on a page: what it means in the page's language and what to do next. The API's own detail and issues, the
 * code and the request ID are folded below, for a report.
 */
export function problemBody(locale: Locale, input: ProblemPageInput): TemplateResult {
  const { problem, requestId } = input;
  const t = TEXT[locale];
  return html`<div class="grid max-w-prose gap-4" data-problem=${problem.code}>
    <div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${problemHeading(locale, input)}</h1>
      <p class="text-sm" data-problem-text>${problemExplanation(locale, problem) ?? problem.message}</p>
    </div>
    <div class="flex flex-wrap items-center gap-2">${nextStep(locale, input)}</div>
    <details class="text-muted-foreground min-w-0 text-sm" data-problem-detail>
      <summary class="cursor-pointer">${t.technical}</summary>
      <div class="mt-2 grid gap-2">
        <p class="wrap-anywhere" lang="en">${problem.message}</p>
        ${
          problem.issues === undefined
            ? nothing
            : html`<ul class="list-disc pl-5" lang="en">
                ${problem.issues.map((issue) => html`<li class="wrap-anywhere"><code>${issue.path}</code> ${issue.message}</li>`)}
              </ul>`
        }
        <p>${t.code}: <code>${problem.code}</code></p>
        <div class="flex flex-wrap items-center gap-2">
          <span class="min-w-0">${t.requestId}: <code class="break-all">${requestId}</code></span>
          ${input.scripted ? copyButton(browseText(locale), requestId, t.copyRequestId, t.manualRequestId) : nothing}
        </div>
      </div>
    </details>
  </div>`;
}
