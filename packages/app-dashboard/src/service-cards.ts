import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { SERVICE_LABELS, type Locale } from '@be-music/service-web-theme';
import { buttonIcon } from './button-icon.ts';

const DESCRIPTIONS = {
  ja: { play: '楽曲をプレイする', scoreboard: 'ランキングを見る', registry: '楽曲を探す・公開する' },
  en: { play: 'Play tracks', scoreboard: 'View rankings', registry: 'Find and publish tracks' },
} as const;

/** The services a player opens from here, as cards: on the Dashboard and in the account settings. */
export function serviceCards(input: {
  locale: Locale;
  label: string;
  /** Where each service's card goes; a service without one has no card. */
  destinations: { play?: string; scoreboard?: string; registry?: string };
}): TemplateResult {
  return html`<nav class="grid gap-3 md:grid-cols-3" aria-label=${input.label}>
    ${(['play', 'scoreboard', 'registry'] as const).map((service) => {
      const href = input.destinations[service];
      return href === undefined
        ? nothing
        : html` <a
            class="hover:bg-muted flex items-center gap-3 rounded-xl border p-4 no-underline"
            data-card-link
            href=${href}
          >
            <span class="bg-muted grid size-9 shrink-0 place-items-center rounded-lg">${buttonIcon(service)}</span>
            <span class="grid min-w-0 gap-1 text-sm"
              ><span class="font-semibold">${SERVICE_LABELS[service]}</span>
              <span class="text-muted-foreground">${DESCRIPTIONS[input.locale][service]}</span></span
            >
            <span class="text-muted-foreground ms-auto" aria-hidden="true">→</span>
          </a>`;
    })}
  </nav>`;
}
