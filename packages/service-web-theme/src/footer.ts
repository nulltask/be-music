import type { BuildInfo } from './build-info.ts';
import type { Locale } from './locale.ts';

/**
 * Dashboard, Play, Scoreboard, then Registry. Accounts is reached from the Dashboard, and Donate is not in this row.
 */
export const SERVICE_NAMES = ['dashboard', 'play', 'scoreboard', 'registry'] as const;

export type ServiceName = (typeof SERVICE_NAMES)[number];

/** Public names. */
export const SERVICE_LABELS: Record<ServiceName, string> = {
  dashboard: 'Dashboard',
  play: 'Play',
  scoreboard: 'Scoreboard',
  registry: 'Registry',
};

/** Keep navigation, the service notice and release details in separate rows. */
export const SERVICE_FOOTER_CLASS =
  'text-muted-foreground mx-auto grid max-w-5xl grid-cols-1 gap-y-3 border-t px-4 py-6 text-xs leading-relaxed **:aria-[current=page]:font-semibold **:aria-[current=page]:text-foreground';

export const SERVICE_FOOTER_NAV_CLASS = 'flex flex-wrap items-center gap-x-4 gap-y-1';

export const SERVICE_FOOTER_LINK_CLASS = 'underline underline-offset-4 hover:text-foreground';

/**
 * The full-width, three-column footer: build line on the left, service links in the centre, copyright on the right.
 * Stacks centred on a narrow screen.
 */
export const SERVICE_FOOTER_COLUMNS_CLASS =
  'text-muted-foreground grid w-full grid-cols-1 items-center justify-items-center gap-x-4 gap-y-1 border-t px-4 py-3 text-center text-xs sm:grid-cols-2 lg:grid-cols-[1fr_auto_1fr] **:aria-[current=page]:font-semibold **:aria-[current=page]:text-foreground';

export const SERVICE_COPYRIGHT = '© 2026 Be-Music Dev Team · MIT License';

const SERVICE_PREFIXES = ['accounts', 'play', 'scoreboard', 'registry', 'donate'] as const;

export interface ServiceFooterInput {
  /** The service this page is. Omit it on Donate, which is not in the link row. */
  current?: ServiceName;
  /**
   * Host of the page, for the services `origins` leaves out. Preview hosts link to preview siblings. An unknown host,
   * including local development, uses production, as the Player and Scoreboard already do.
   */
  hostname?: string;
  /**
   * The origins the deployment configures (`configuredServiceOrigins`), which win over those derived from `hostname`.
   * A deployment on workers.dev has no common parent domain to derive them from, so a deployed Worker passes them all.
   */
  origins?: Partial<Record<ServiceName, string>>;
  /** Keep a running application open when following a service link. */
  serviceLinksNewTab?: boolean;
  /** Related links next to the service list. */
  siteLinks?: readonly { href: string; label: string; newTabTitle?: string }[];
  /** Escaped HTML that belongs only to this site. The caller escapes text and attributes. */
  siteHTML?: string;
  copyright?: string;
  buildInfo?: BuildInfo;
  release?: {
    version: string;
    initial: string;
    changes: readonly { version: string; date: string; items: readonly Record<Locale, string>[] }[];
  };
  /** Accessible name of the service list. */
  navLabel?: string;
  /** Extra class on the footer element, for a site that positions it. */
  className?: string;
  /**
   * Language of the Public Beta line. `both` includes English and Japanese, for the player, which keeps both on the
   * page. Omitted means English.
   */
  locale?: Locale | 'both';
  /**
   * `columns` lays the footer out in one full-width row: the build line, the service links, then this site's content
   * and the copyright. Omitted means the stacked footer.
   */
  layout?: 'stacked' | 'columns';
  /** A localized service notice replaces the default. False omits the notice when it appears elsewhere. */
  publicBeta?: boolean | string;
}

/**
 * The environment site (`be-music.app` or `preview.be-music.app`) for a public host. Dashboard is that site. The other
 * services are one label in front of it. A branch Preview URL of the preview Player uses the preview site.
 */
export function serviceSite(hostname: string): string {
  const host = hostname.toLowerCase();
  if (host.endsWith('-play-preview.be-music.workers.dev')) return 'preview.be-music.app';
  for (const prefix of SERVICE_PREFIXES) {
    if (host.startsWith(`${prefix}.`)) return host.slice(prefix.length + 1);
  }
  if (host === 'be-music.app' || host === 'preview.be-music.app') return host;
  return 'be-music.app';
}

/** The origins a deployment configures for its services (cloudflare.config.ts), each absolute. */
export interface ConfiguredServiceOrigins {
  /** The Dashboard, which also serves Accounts under `/account`. */
  dashboard?: string;
  play?: string;
  scoreboard?: string;
  registry?: string;
}

/**
 * The footer's origins for the services a deployment configures, each with a trailing slash. An empty or malformed
 * value is left out, so the footer derives that one from the page's host.
 */
export function configuredServiceOrigins(configured: ConfiguredServiceOrigins): Partial<Record<ServiceName, string>> {
  const origin = (value: string | undefined): string | undefined => {
    if (!value?.trim()) return undefined;
    try {
      const url = new URL(value.trim());
      return url.protocol === 'https:' || url.protocol === 'http:' ? `${url.origin}/` : undefined;
    } catch {
      return undefined;
    }
  };
  const dashboard = origin(configured.dashboard);
  const result: Partial<Record<ServiceName, string>> = {};
  if (dashboard !== undefined) result.dashboard = dashboard;
  const play = origin(configured.play);
  if (play !== undefined) result.play = play;
  const scoreboard = origin(configured.scoreboard);
  if (scoreboard !== undefined) result.scoreboard = scoreboard;
  const registry = origin(configured.registry);
  if (registry !== undefined) result.registry = registry;
  return result;
}

/** The Dashboard's page on its host, whose top page introduces Be-Music. */
const DASHBOARD_PATH = 'dashboard';

/**
 * Where each service's link goes: the configured origins, then those next to `hostname`. Every service opens at its
 * top page except the Dashboard, whose host shows the introduction of Be-Music there.
 */
export function serviceHrefs(input: Pick<ServiceFooterInput, 'hostname' | 'origins'>): Record<ServiceName, string> {
  const hrefs = serviceOrigins(input.hostname ?? '');
  for (const name of SERVICE_NAMES) {
    const origin = input.origins?.[name];
    if (origin !== undefined && origin !== '') hrefs[name] = origin;
  }
  hrefs.dashboard = `${hrefs.dashboard.replace(/\/$/, '')}/${DASHBOARD_PATH}`;
  return hrefs;
}

/** Absolute origins of the four services next to `hostname`, each with a trailing slash. */
export function serviceOrigins(hostname: string): Record<ServiceName, string> {
  const site = serviceSite(hostname);
  return {
    dashboard: `https://${site}/`,
    play: `https://play.${site}/`,
    scoreboard: `https://scoreboard.${site}/`,
    registry: `https://registry.${site}/`,
  };
}
