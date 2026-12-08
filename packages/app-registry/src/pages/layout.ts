import {
  serviceOrigins,
  SERVICE_CSS,
  type BuildInfo,
  type Locale,
  type ServiceHeaderAccount,
} from '@be-music/service-web-theme';
import {
  html,
  nothing,
  renderHTML,
  serviceFooterTemplate,
  serviceHeaderTemplate,
  serviceSkipLinkTemplate,
  unsafeHTML,
  type TemplateResult,
} from '@be-music/service-web-theme/server';
import { pageText } from './text.ts';

export interface PageFrame {
  locale: Locale;
  requestURL: string;
  account?: ServiceHeaderAccount;
  buildInfo?: BuildInfo;
  /** The client script's URL, on pages that upload. */
  clientScript?: string;
  /** Seconds until the page reloads itself, while a job runs (polling, section 3.2). */
  refreshSeconds?: number;
  /** A difficulty table's header URL, which `<meta name="bmstable">` names for the tools that read tables. */
  bmstable?: string;
}

/**
 * The content security policy of the author pages: no inline script, the one client script from this origin, and
 * requests only back to the Registry. Forms post to the Registry; trying a draft redirects to `playOrigin`, which
 * `form-action` must allow too. The upload renews an ended session in a hidden frame that passes through Accounts
 * (`accountsOrigin`) and comes back to the Registry; only the page it lands on may be framed, and only by the Registry.
 */
export const pageCSP = (playOrigin: string, accountsOrigin: string, frameAncestors = "'none'") =>
  `default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'self' ${accountsOrigin}; frame-ancestors ${frameAncestors}; base-uri 'none'; form-action 'self' ${playOrigin}`;

/** A Registry page in the shared service frame (header, footer, theme), rendered on the server. */
export function renderPage(frame: PageFrame, title: string, body: TemplateResult): string {
  const t = pageText(frame.locale);
  const hostname = new URL(frame.requestURL).hostname;
  const origins = serviceOrigins(hostname);
  return renderHTML(
    html`<!doctype html>
      <html lang=${frame.locale}>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <meta name="robots" content="noindex" />
          ${
            frame.refreshSeconds === undefined
              ? nothing
              : html`<meta http-equiv="refresh" content=${String(frame.refreshSeconds)} />`
          }
          ${frame.bmstable === undefined ? nothing : html`<meta name="bmstable" content=${frame.bmstable} />`}
          <title>${title} · ${t.service}</title>
          ${unsafeHTML(`<style>${SERVICE_CSS}</style>`)}
          ${frame.clientScript === undefined ? nothing : html`<script src=${frame.clientScript} defer></script>`}
        </head>
        <body class="bg-background text-foreground min-h-svh antialiased">
          ${serviceSkipLinkTemplate(frame.locale)}
          ${serviceHeaderTemplate({
            locale: frame.locale,
            title: t.service,
            homeHref: '/',
            playHref: origins.play,
            accountHref: frame.account === undefined ? '/api/auth/sign-in' : '/api/auth/manage',
            account: frame.account,
            requestURL: frame.requestURL,
          })}
          <main class="mx-auto grid max-w-5xl gap-8 px-4 pt-8 pb-12" id="main">${body}</main>
          ${serviceFooterTemplate({
            // The footer lists the services players use; the Registry joins it when it opens to the public.
            hostname,
            navLabel: frame.locale === 'ja' ? 'サービス' : 'Services',
            siteHTML: 'Be-Music',
            buildInfo: frame.buildInfo,
            locale: frame.locale,
          })}
        </body>
      </html>`,
  );
}

/** The response headers of a private author page served at `requestURL`. */
export function pageHeaders(requestURL: string, frameAncestors?: string): Record<string, string> {
  const origins = serviceOrigins(new URL(requestURL).hostname);
  return {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'private, no-store',
    vary: 'cookie, accept-language',
    'content-security-policy': pageCSP(new URL(origins.play).origin, new URL(origins.dashboard).origin, frameAncestors),
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
  };
}
