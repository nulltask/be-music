import { css, unsafeCSS } from 'lit';
import type { BeMusicTheme } from '../theme.ts';
import { BASECOAT_THEME_CSS } from './basecoat.generated.ts';

/**
 * The Basecoat look: Basecoat's components (the elements' buttons, fields and selects carry its class names) and the
 * colours, borders and backgrounds of the elements' own parts, all from the page's Basecoat tokens (`--background`,
 * `--card`, `--border`, `--primary`, `--muted-foreground`, `--radius` and the rest), which inherit into the shadow
 * roots. Pass it to `defineBeMusicElements(registry, { theme: basecoatTheme })`.
 */
export const basecoatTheme: BeMusicTheme = [
  unsafeCSS(BASECOAT_THEME_CSS),
  css`
    :host {
      color: var(--foreground, #edf2fa);
      font-family: var(--font-sans, system-ui, sans-serif);
    }
    .muted,
    .artist,
    .stats,
    .facts,
    dt,
    th,
    .eyebrow,
    .panel h3,
    label:not([part~='meter']),
    summary {
      color: var(--muted-foreground, #9baac0);
    }
    tbody th {
      color: inherit;
    }
    .panel,
    .hud-primary {
      background: var(--card, #18181b);
      color: var(--card-foreground, inherit);
      border: 1px solid var(--border, #ffffff1a);
      border-radius: var(--radius, 0.625rem);
    }
    .panel h3 {
      font-weight: 600;
    }
    progress {
      appearance: none;
      height: 6px;
      border: 0;
      border-radius: 999px;
      overflow: hidden;
      background: var(--muted, #27272a);
    }
    progress::-webkit-progress-bar {
      background: var(--muted, #27272a);
    }
    progress::-webkit-progress-value {
      background: var(--primary, #edf2fa);
    }
    progress::-moz-progress-bar {
      background: var(--primary, #edf2fa);
    }
    .screen,
    :host(be-music-preview-select) {
      background: var(--background, #171717);
    }
    .search-error {
      color: var(--destructive, #f87171);
    }
    /* A list with sections: each one a panel, its heading a brighter band that its rows scroll under. */
    :host(be-music-preview-select) .sectioned > li {
      background: var(--card, #171717);
    }
    :host(be-music-preview-select) .section-header {
      background: var(--accent, #3f3f46);
    }
    :host(be-music-preview-select) .section-header .artist {
      color: color-mix(in srgb, var(--foreground, #edf2fa) 85%, transparent);
    }
    :host(be-music-preview-select) .section-header .thumb {
      background: var(--background, #0c1018);
    }
    :host(be-music-preview-select) .sectioned ul > li + li {
      border-top: 1px solid var(--border, #ffffff1a);
    }
    :host(be-music-preview-select) .sectioned [part~='row'] {
      border-radius: 0;
    }
    :host(be-music-preview-select) .sectioned [part~='row']:not(:hover) {
      background: none;
    }
    /* The preview's list: the level as bright as the title, beside the muted genre. */
    :host(be-music-preview-select) .level {
      color: var(--foreground, #edf2fa);
    }
    /* The chart list: the current row filled, the level in the primary colour. */
    [part~='row'] {
      border-color: transparent;
    }
    [part~='row'][aria-current='true'] {
      background: var(--accent, #293d59);
      color: var(--accent-foreground, inherit);
      border-color: var(--border, transparent);
    }
    [part~='row-kind'] {
      color: var(--primary, #abcaff);
    }
    /* A gauge inside a result's panel: a rule above it instead of a box of its own. */
    .player > be-music-gauge-panel::part(panel) {
      background: none;
      border: 0;
      border-top: 1px solid var(--border, #ffffff1a);
      border-radius: 0;
    }
    [part~='paused'] {
      background: color-mix(in oklch, var(--background, #09090b) 80%, transparent);
      border-radius: var(--radius, 0.625rem);
    }
    .gameplay[data-orientation='portrait'] .hud-primary {
      background: transparent;
      border: 0;
    }
    .gameplay[data-orientation='portrait'] .hud-details > summary {
      border-radius: calc(var(--radius, 0.625rem) - 4px);
      background: var(--accent, #3f3f46);
      color: var(--accent-foreground, inherit);
    }
    .gameplay[data-orientation='portrait'] .hud-extra {
      background: color-mix(in oklch, var(--background, #09090b) 96%, transparent);
      border: 1px solid var(--border, #ffffff1a);
      border-radius: var(--radius, 0.625rem);
    }
    .thumb {
      background: var(--muted, #0c1018);
      border-radius: calc(var(--radius, 0.625rem) - 4px);
    }
    /* The cabinet arrangement of the gameplay HUD. */
    .cabinet .play-frame {
      border: 1px solid var(--border, #ffffff1a);
      border-radius: var(--radius, 0.625rem);
    }
    .cabinet .chart-progress {
      background: var(--muted, #27272a);
      border-radius: 999px;
    }
    .cabinet .progress-fill {
      background: var(--primary, #edf2fa);
      opacity: 1;
    }
    .cabinet .key {
      color: var(--foreground, #edf2fa);
    }
    .cabinet .key[data-kind='black'],
    .cabinet .key[data-kind='scratch'],
    .cabinet .key[data-kind='wheel-up'],
    .cabinet .key[data-kind='wheel-down'] {
      color: var(--muted-foreground, #9baac0);
    }
    .cabinet .bar[data-kind='you'] {
      color: var(--primary, #edf2fa);
    }
    .cabinet .bar[data-kind='best'] {
      color: var(--chart-2, #34d399);
    }
    .cabinet .bar[data-kind='target'] {
      color: var(--destructive, #f87171);
    }
    .cabinet .difficulty {
      background: var(--primary, #edf2fa);
      color: var(--primary-foreground, #18181b);
    }
    .cabinet .fast,
    .cabinet .timing-mark[data-side='early'] {
      color: var(--chart-1, #60a5fa);
    }
    .cabinet .slow,
    .cabinet .timing-mark[data-side='late'] {
      color: var(--destructive, #f87171);
    }
    .cabinet .pacemaker {
      border-color: var(--border, #ffffff1a);
    }
    .cabinet .cabinet-details {
      background: color-mix(in oklch, var(--background, #09090b) 96%, transparent);
      border: 1px solid var(--border, #ffffff1a);
      border-radius: var(--radius, 0.625rem);
    }
  `,
];
