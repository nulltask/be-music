import { SERVICE_CSS_HASH } from './styles.generated.ts';
export type { BuildInfo } from './build-info.ts';
export { localTimePresentation, type LocalTimePrecision } from './local-time-model.ts';
export {
  configuredServiceOrigins,
  serviceOrigins,
  serviceSite,
  SERVICE_COPYRIGHT,
  SERVICE_FOOTER_CLASS,
  SERVICE_FOOTER_COLUMNS_CLASS,
  SERVICE_FOOTER_LINK_CLASS,
  SERVICE_FOOTER_NAV_CLASS,
  SERVICE_LABELS,
  SERVICE_NAMES,
  type ConfiguredServiceOrigins,
  type ServiceFooterInput,
  type ServiceName,
} from './footer.ts';
export type {
  ServiceAccountMenu,
  ServiceAccountMenuLink,
  ServiceHeaderAccount,
  ServiceHeaderInput,
} from './header-model.ts';
export { PUBLIC_BETA_DELETION, PUBLIC_BETA_LABEL, publicBetaNotice } from './public-beta.ts';
export {
  LOCALE_COOKIE,
  LOCALE_NAMES,
  LOCALES,
  isLocale,
  localeFromCookie,
  localeSetCookie,
  resolveLocale,
  withLocale,
  type Locale,
} from './locale.ts';
export { percentDecoded } from './percent-decode.ts';
/**
 * Compiled Tailwind CSS v4 and Basecoat. `prepare` regenerates it; see scripts/build-css.ts. A page links it from
 * `SERVICE_STYLESHEET_PATH` rather than inlining it: about 240 KB that browsers then keep instead of reading it again.
 */
export { SERVICE_CSS } from './styles.generated.ts';
/** Where a service serves `SERVICE_CSS`: its name carries a content hash, so browsers and caches may keep it forever. */
export const SERVICE_STYLESHEET_PATH = `/assets/service.${SERVICE_CSS_HASH}.css`;
/** The response headers of `SERVICE_STYLESHEET_PATH`. */
export const SERVICE_STYLESHEET_HEADERS = {
  'content-type': 'text/css; charset=utf-8',
  'cache-control': 'public, max-age=31536000, immutable',
} as const;
export {
  resolveSkeleton,
  skeletonLabel,
  skeletonLength,
  type SkeletonInput,
  type SkeletonLength,
  type SkeletonShape,
} from './skeleton-model.ts';
export { resolveProgress, type ProgressInput } from './progress-model.ts';
