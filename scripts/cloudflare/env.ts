import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * What makes a deployment one operator's stays out of the repository: the account, the D1 database IDs, the domain
 * (or the `workers.dev` subdomain) and where the Workers run. `cloudflare.config.ts` and the `db:migrate:*` scripts read them from the
 * environment, so anyone can deploy Be-Music to their own account, on their own domain or on workers.dev. CI sets them from GitHub secrets and
 * variables; locally they come from the process environment or the git-ignored `.env.cloudflare` at the repository root
 * (see `.env.cloudflare.example`).
 */
export const CLOUDFLARE_ENV_FILE = resolve(import.meta.dirname, '../../.env.cloudflare');

/** The D1 database ID local runs (`cf dev`, `--local` migrations) use when no real ID is set; `cf` wants a v4 UUID. */
export const LOCAL_D1_DATABASE_ID = '10ca1000-0000-4000-8000-000000000000';

/**
 * The site local runs (`cf dev`) link to when neither `SITE_DOMAIN` nor `WORKERS_DEV_SUBDOMAIN` is set: the official
 * deployment, as the pages do on a host they do not know.
 */
export const LOCAL_SITE_DOMAIN = 'be-music.app';

/** Whether a `cf` invocation only touches local simulations, so the real IDs are not needed. */
export function isLocalCloudflareCommand(argv: readonly string[]): boolean {
  return argv[0] === 'dev' || argv.includes('--local');
}

/**
 * The value of `name`, or `local` for a local command. A deploy or a remote migration without the value fails, so it can
 * never fall back to whichever account the `cf` session is signed in to.
 */
export function resolveCloudflareEnv<Local extends string | undefined>(
  name: string,
  env: Record<string, string | undefined>,
  argv: readonly string[],
  local: Local,
): string | Local {
  const value = env[name]?.trim();
  if (value) return value;
  if (isLocalCloudflareCommand(argv)) return local;
  throw new Error(`${name} is not set. Set it in the environment or in .env.cloudflare (see .env.cloudflare.example).`);
}

/** The services a deployment runs, each on its own host. Donate lives in another repository but is linked to. */
export const SERVICE_NAMES = ['dashboard', 'play', 'scoreboard', 'registry', 'donate'] as const;
export type ServiceName = (typeof SERVICE_NAMES)[number];

/**
 * Where an environment's services answer. With a custom domain (`customDomains: true`) each Worker gets a custom domain
 * and `workers.dev` stays off; on `workers.dev` each Worker answers only there, on `<worker>.<subdomain>.workers.dev`.
 */
export interface ServiceHosts {
  readonly customDomains: boolean;
  /** The bare host of each service, e.g. `play.be-music.app` or `play-preview.example.workers.dev`. */
  readonly hosts: Readonly<Record<ServiceName, string>>;
}

const DOMAIN_PATTERN = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
const LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * The hosts of the production or preview environment. `SITE_DOMAIN` (`be-music.app` for the official deployment) puts
 * the Dashboard on that domain and every other service on a subdomain of it, the preview on `preview.<SITE_DOMAIN>`;
 * the zone must be in the account. Without a domain of one's own, `WORKERS_DEV_SUBDOMAIN` (the account's `workers.dev`
 * subdomain) runs each Worker on `<worker>.<subdomain>.workers.dev`, the preview's Workers with a `-preview` suffix.
 * A local command (`cf dev`) without either links the official deployment's hosts (`LOCAL_SITE_DOMAIN`).
 */
export function resolveServiceHosts(
  env: Record<string, string | undefined>,
  argv: readonly string[],
  preview: boolean,
): ServiceHosts {
  const siteHosts = (domain: string) => {
    const site = preview ? `preview.${domain}` : domain;
    return {
      dashboard: site,
      play: `play.${site}`,
      scoreboard: `scoreboard.${site}`,
      registry: `registry.${site}`,
      donate: `donate.${site}`,
    };
  };
  const domain = env.SITE_DOMAIN?.trim().toLowerCase();
  const subdomain = env.WORKERS_DEV_SUBDOMAIN?.trim().toLowerCase();
  if (domain) {
    if (!DOMAIN_PATTERN.test(domain)) {
      throw new Error(`SITE_DOMAIN must be a bare domain name such as example.com, not ${JSON.stringify(domain)}.`);
    }
    return { customDomains: true, hosts: siteHosts(domain) };
  }
  if (subdomain || !isLocalCloudflareCommand(argv)) {
    if (!subdomain) {
      throw new Error(
        'Set SITE_DOMAIN to serve on your own domain, or WORKERS_DEV_SUBDOMAIN to serve on workers.dev, in the ' +
          'environment or in .env.cloudflare (see .env.cloudflare.example).',
      );
    }
    if (!LABEL_PATTERN.test(subdomain)) {
      throw new Error(
        `WORKERS_DEV_SUBDOMAIN must be the account's workers.dev subdomain such as example, not ${JSON.stringify(subdomain)}.`,
      );
    }
    const suffix = preview ? '-preview' : '';
    const host = (service: ServiceName) => `${service}${suffix}.${subdomain}.workers.dev`;
    return {
      customDomains: false,
      hosts: {
        dashboard: host('dashboard'),
        play: host('play'),
        scoreboard: host('scoreboard'),
        registry: host('registry'),
        donate: host('donate'),
      },
    };
  }
  return { customDomains: false, hosts: siteHosts(LOCAL_SITE_DOMAIN) };
}

/**
 * The placement from `WORKER_PLACEMENT_REGION`, a cloud region such as `aws:ap-northeast-1`: the Workers that query D1
 * run there, next to the databases' primaries. Unset, they run next to the visitor.
 */
export function resolvePlacement(env: Record<string, string | undefined>): { region: string } | undefined {
  const region = env.WORKER_PLACEMENT_REGION?.trim();
  if (!region) return undefined;
  if (!/^(aws|gcp|azure):[a-z0-9-]+$/.test(region)) {
    throw new Error(
      `WORKER_PLACEMENT_REGION must be a cloud region such as aws:ap-northeast-1, not ${JSON.stringify(region)}.`,
    );
  }
  return { region };
}

/**
 * The host the Registry serves published files on, from `USER_CONTENT_DOMAIN`: that domain for production and
 * `preview.<domain>` for the preview. It must be a registrable domain apart from `SITE_DOMAIN`, never one of its
 * subdomains, so uploaded files never share a site with the services (docs/services.md section 4); its zone must be in
 * the account. Unset, the Registry's own host serves them.
 */
export function resolveUserContentHost(env: Record<string, string | undefined>, preview: boolean): string | undefined {
  const domain = env.USER_CONTENT_DOMAIN?.trim().toLowerCase();
  if (!domain) return undefined;
  if (!DOMAIN_PATTERN.test(domain)) {
    throw new Error(
      `USER_CONTENT_DOMAIN must be a bare domain name such as example.net, not ${JSON.stringify(domain)}.`,
    );
  }
  const site = env.SITE_DOMAIN?.trim().toLowerCase();
  if (site && (domain === site || domain.endsWith(`.${site}`) || site.endsWith(`.${domain}`))) {
    throw new Error('USER_CONTENT_DOMAIN must be a domain apart from SITE_DOMAIN, not one of its subdomains.');
  }
  return preview ? `preview.${domain}` : domain;
}

let envFileLoaded = false;

function loadCloudflareEnvFile(): void {
  if (envFileLoaded) return;
  envFileLoaded = true;
  // Values already in the environment win over the file.
  if (existsSync(CLOUDFLARE_ENV_FILE)) process.loadEnvFile(CLOUDFLARE_ENV_FILE);
}

/** The arguments after the `cf` or script name, e.g. `['deploy', '--mode', 'preview']`. */
function commandArgs(): string[] {
  return process.argv.slice(2);
}

/** `CLOUDFLARE_ACCOUNT_ID`, pinned in each config so a `cf` session signed in to another account cannot deploy. */
export function cloudflareAccountId(): string | undefined {
  loadCloudflareEnvFile();
  return resolveCloudflareEnv('CLOUDFLARE_ACCOUNT_ID', process.env, commandArgs(), undefined);
}

/** A D1 database ID from `name`, e.g. `SCOREBOARD_D1_PREVIEW_ID`. */
export function d1DatabaseId(name: string, argv: readonly string[] = commandArgs()): string {
  loadCloudflareEnvFile();
  return resolveCloudflareEnv(name, process.env, argv, LOCAL_D1_DATABASE_ID);
}

/** The hosts of the production or preview environment (`resolveServiceHosts`). */
export function serviceHosts(preview: boolean, argv: readonly string[] = commandArgs()): ServiceHosts {
  loadCloudflareEnvFile();
  return resolveServiceHosts(process.env, argv, preview);
}

/** The placement of the Workers that query D1 (`resolvePlacement`). */
export function workerPlacement(): { region: string } | undefined {
  loadCloudflareEnvFile();
  return resolvePlacement(process.env);
}

/** The host the Registry serves published files on (`resolveUserContentHost`), or undefined for its own host. */
export function userContentHost(preview: boolean): string | undefined {
  loadCloudflareEnvFile();
  return resolveUserContentHost(process.env, preview);
}
